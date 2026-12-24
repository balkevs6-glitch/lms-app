import { supabase } from "../../supabaseClient";

const BUCKET = "project-files";

const BLOCKED_ACTIVE_EXTENSION_RE = /\.(svg|html|htm|xhtml|xml|js|mjs)$/i;

const ACTIVE_MIME_TYPES = new Set([
    "image/svg+xml",
    "image/svg",
    "text/html",
    "application/xhtml+xml",
    "text/javascript",
    "application/javascript",
    "application/x-javascript",
    "text/ecmascript",
    "application/ecmascript",
    "application/xml",
    "text/xml",
]);

function hasActiveContentExtension(fileName) {
    if (typeof fileName !== "string") return false;
    return BLOCKED_ACTIVE_EXTENSION_RE.test(fileName.trim());
}

export function getSafeUploadContentType(file) {
    const rawType =
        typeof file?.type === "string"
            ? file.type.split(";")[0].trim().toLowerCase()
            : "";

    if (!rawType || ACTIVE_MIME_TYPES.has(rawType) || hasActiveContentExtension(file?.name)) {
        return "application/octet-stream";
    }

    return rawType;
}

export function validateStorageName(name) {
    if (typeof name !== "string") {
        return { error: new Error("Invalid name: must be a non-empty string.") };
    }

    if (name.includes("\0") || /[\x00-\x1f\x7f]/.test(name)) {
        return { error: new Error("Invalid name: contains null bytes or control characters.") };
    }

    if (name.includes("/") || name.includes("\\")) {
        return { error: new Error("Invalid name: cannot contain path separators ('/' or '\\').") };
    }

    const trimmed = name.trim();
    if (!trimmed) {
        return { error: new Error("Invalid name: cannot be empty.") };
    }

    if (trimmed === "." || trimmed === "..") {
        return { error: new Error("Invalid name: '.' and '..' are not allowed.") };
    }

    return { error: null, value: trimmed };
}

export function validateStoragePath(path = "") {
    if (path === "" || path === null || path === undefined) {
        return { error: null, value: "" };
    }

    if (typeof path !== "string") {
        return { error: new Error("Invalid folder path.") };
    }

    if (path.includes("\0") || /[\x00-\x1f\x7f]/.test(path)) {
        return { error: new Error("Invalid folder path: contains null bytes or control characters.") };
    }

    if (path.includes("\\")) {
        return { error: new Error("Invalid folder path: cannot contain backslashes.") };
    }

    if (path.startsWith("/") || path.endsWith("/")) {
        return { error: new Error("Invalid folder path: cannot start or end with a path separator.") };
    }

    const segments = path.split("/");
    const cleanSegments = [];
    for (const segment of segments) {
        if (!segment) {
            return { error: new Error("Invalid folder path: cannot contain empty path segments.") };
        }
        const check = validateStorageName(segment);
        if (check.error) {
            return { error: new Error(`Invalid folder path: ${check.error.message}`) };
        }
        cleanSegments.push(check.value);
    }

    return { error: null, value: cleanSegments.join("/") };
}

export function getFullPath(projectId, currentPath = "", fileName = "") {
    const normalizedProjectId =
        typeof projectId === "number" && Number.isFinite(projectId)
            ? String(projectId)
            : projectId;

    const projectCheck = validateStorageName(normalizedProjectId);
    if (projectCheck.error) {
        throw new Error(`Invalid project ID: ${projectCheck.error.message}`);
    }

    const pathCheck = validateStoragePath(currentPath);
    if (pathCheck.error) {
        throw pathCheck.error;
    }

    const parts = [projectCheck.value];
    if (pathCheck.value) {
        parts.push(pathCheck.value);
    }

    if (fileName !== "" && fileName !== null && fileName !== undefined) {
        const fileCheck = validateStorageName(fileName);
        if (fileCheck.error) {
            throw fileCheck.error;
        }
        parts.push(fileCheck.value);
    }

    return parts.join("/");
}

function resolveFullPath(projectId, currentPath = "", fileName = "") {
    try {
        return { path: getFullPath(projectId, currentPath, fileName), error: null };
    } catch (error) {
        return { path: null, error };
    }
}

// List all files and folders in the current project directory
export async function listProjectFiles(projectId, currentPath = "") {
    const { path: folderPath, error: pathError } = resolveFullPath(projectId, currentPath);
    if (pathError) {
        return { data: [], error: pathError };
    }

    const { data, error } = await supabase.storage
        .from(BUCKET)
        .list(folderPath, {
            sortBy: { column: "name", order: "asc" },
        });

    if (error) {
        console.error("Error listing files:", error);
        return { data: [], error };
    }

    // Filter out internal placeholder files like .keep
    const filtered = (data || []).filter((item) => item.name !== ".keep");

    const items = filtered.map((item) => {
        // Folders in Supabase Storage have id === null or metadata === null
        const isFolder = item.id === null || !item.metadata || item.metadata.mimetype === undefined;
        const isZip =
            item.name.endsWith(".zip") ||
            item.name.endsWith(".tar") ||
            item.name.endsWith(".rar") ||
            item.name.endsWith(".gz");

        let type = "file";
        if (isFolder) type = "folder";
        else if (isZip) type = "archive";

        return {
            id: item.id || `folder-${item.name}`,
            name: item.name,
            type,
            size: item.metadata?.size || 0,
            updatedAt: item.updated_at || item.created_at,
            metadata: item.metadata,
        };
    });

    return { data: items, error: null };
}

export const MAX_PROJECT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

// Upload a single or multiple files
export async function uploadProjectFile(projectId, currentPath, file, { overwrite = false } = {}) {
    if (!file || typeof file.name !== "string") {
        return { data: null, error: new Error("Invalid file provided for upload.") };
    }

    if (typeof file.size === "number" && file.size > MAX_PROJECT_FILE_BYTES) {
        return {
            data: null,
            error: new Error(
                `File "${file.name}" exceeds the ${Math.round(MAX_PROJECT_FILE_BYTES / (1024 * 1024))} MB size limit.`
            ),
        };
    }

    const nameCheck = validateStorageName(file.name);
    if (nameCheck.error) {
        return { data: null, error: nameCheck.error };
    }

    const { path, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    const result = await supabase.storage.from(BUCKET).upload(path, file, {
        upsert: Boolean(overwrite),
        contentType: getSafeUploadContentType(file),
    });

    if (
        result.error &&
        !overwrite &&
        (result.error.statusCode === "409" ||
            result.error.status === 409 ||
            /already exists/i.test(result.error.message || ""))
    ) {
        return {
            data: null,
            error: new Error(
                `A file named "${nameCheck.value}" already exists here. Rename or delete it first.`
            ),
        };
    }

    return result;
}

// Create an empty folder using a hidden .keep file
export async function createProjectFolder(projectId, currentPath, folderName) {
    const folderCheck = validateStorageName(folderName);
    if (folderCheck.error) {
        return { data: null, error: folderCheck.error };
    }

    const { path: folderPath, error: pathError } = resolveFullPath(projectId, currentPath, folderCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    const keepPath = `${folderPath}/.keep`;
    const placeholder = new Blob([""], { type: "text/plain" });

    const result = await supabase.storage.from(BUCKET).upload(keepPath, placeholder, {
        upsert: false,
        contentType: "text/plain",
    });

    if (
        result.error &&
        (result.error.statusCode === "409" ||
            result.error.status === 409 ||
            /already exists/i.test(result.error.message || ""))
    ) {
        return {
            data: null,
            error: new Error(`A folder named "${folderCheck.value}" already exists here.`),
        };
    }

    return result;
}

// Rename a file or folder
export async function renameProjectItem(projectId, currentPath, oldName, newName, isFolder = false) {
    const oldCheck = validateStorageName(oldName);
    if (oldCheck.error) {
        return { data: null, error: oldCheck.error };
    }

    const newCheck = validateStorageName(newName);
    if (newCheck.error) {
        return { data: null, error: newCheck.error };
    }

    const { path: oldPath, error: oldPathError } = resolveFullPath(projectId, currentPath, oldCheck.value);
    if (oldPathError) {
        return { data: null, error: oldPathError };
    }

    const { path: newPath, error: newPathError } = resolveFullPath(projectId, currentPath, newCheck.value);
    if (newPathError) {
        return { data: null, error: newPathError };
    }

    if (!isFolder) {
        return supabase.storage.from(BUCKET).move(oldPath, newPath);
    }

    // For folders, move all files within the folder
    const { data: contents, error: listError } = await supabase.storage.from(BUCKET).list(oldPath);
    if (listError) {
        return { error: listError };
    }
    if (!contents || contents.length === 0) {
        // Move placeholder if exists
        return supabase.storage.from(BUCKET).move(`${oldPath}/.keep`, `${newPath}/.keep`);
    }

    const errors = [];
    for (const item of contents) {
        const itemCheck = validateStorageName(item.name);
        if (itemCheck.error) {
            errors.push(itemCheck.error);
            continue;
        }
        const itemOld = `${oldPath}/${itemCheck.value}`;
        const itemNew = `${newPath}/${itemCheck.value}`;
        const { error } = await supabase.storage.from(BUCKET).move(itemOld, itemNew);
        if (error) errors.push(error);
    }

    return { error: errors.length > 0 ? errors[0] : null };
}

// Delete a file or an entire folder
export async function deleteProjectItem(projectId, currentPath, item) {
    const nameCheck = validateStorageName(item?.name);
    if (nameCheck.error) {
        return { data: null, error: nameCheck.error };
    }

    const { path: targetPath, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    if (item.type !== "folder") {
        return supabase.storage.from(BUCKET).remove([targetPath]);
    }

    // If deleting a folder, remove all items inside it
    const { data: folderFiles, error: listError } = await supabase.storage.from(BUCKET).list(targetPath);
    if (listError) {
        return { data: null, error: listError };
    }

    const pathsToDelete = (folderFiles || [])
        .map((file) => {
            const check = validateStorageName(file.name);
            return check.error ? null : `${targetPath}/${check.value}`;
        })
        .filter(Boolean);
    pathsToDelete.push(`${targetPath}/.keep`);

    return supabase.storage.from(BUCKET).remove(Array.from(new Set(pathsToDelete)));
}

// Download a file
export async function downloadProjectFile(projectId, currentPath, fileName) {
    const nameCheck = validateStorageName(fileName);
    if (nameCheck.error) {
        return { error: nameCheck.error };
    }

    const { path, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { error: pathError };
    }

    const { data, error } = await supabase.storage.from(BUCKET).download(path);

    if (error) {
        console.error("Download failed:", error);
        return { error };
    }

    // Trigger browser download
    const blobUrl = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = nameCheck.value;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);

    return { error: null };
}

export async function openProjectFile(projectId, currentPath, fileName) {
    const nameCheck = validateStorageName(fileName);
    if (nameCheck.error) {
        return { error: nameCheck.error };
    }

    if (hasActiveContentExtension(nameCheck.value)) {
        return {
            error: new Error(
                "Active or executable file types (.svg, .html, .htm, .xhtml, .xml, .js, .mjs) cannot be previewed in the browser. Please download the file instead."
            ),
        };
    }

    const { path, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { error: pathError };
    }

    const { data, error } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(path, 60 * 10);

    if (error) {
        console.error("Could not open file:", error);
        return { error };
    }

    const previewWindow = window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    if (!previewWindow) {
        return { error: new Error("The browser blocked the preview tab. Please allow pop-ups for this site.") };
    }

    return { error: null };
}

export async function readProjectTextFile(projectId, currentPath, fileName) {
    const nameCheck = validateStorageName(fileName);
    if (nameCheck.error) {
        return { data: null, error: nameCheck.error };
    }

    const { path, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    const { data: signedUrl, error: signedUrlError } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(path, 60 * 10);

    if (signedUrlError) {
        return { data: null, error: signedUrlError };
    }

    try {
        const response = await fetch(signedUrl.signedUrl);
        if (!response.ok) {
            return { data: null, error: new Error(`Could not read file (${response.status}).`) };
        }
        return { data: await response.text(), error: null };
    } catch (error) {
        return { data: null, error };
    }
}

export async function readProjectDocxFile(projectId, currentPath, fileName) {
    const nameCheck = validateStorageName(fileName);
    if (nameCheck.error) {
        return { data: null, error: nameCheck.error };
    }

    const { path, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    const { data: signedUrl, error: signedUrlError } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(path, 60 * 10);

    if (signedUrlError) {
        return { data: null, error: signedUrlError };
    }

    try {
        const response = await fetch(signedUrl.signedUrl);
        if (!response.ok) {
            return { data: null, error: new Error(`Could not read file (${response.status}).`) };
        }
        return { data: await response.arrayBuffer(), error: null };
    } catch (error) {
        return { data: null, error };
    }
}
