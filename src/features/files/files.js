import { zipSync } from "fflate";
import { supabase } from "../../supabaseClient";

const BUCKET = "project-files";

export const MAX_PROJECT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_ZIP_FILES = 250;
const MAX_ZIP_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB safety guard for in-browser zip
const MAX_TREE_DEPTH = 12;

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

export const IGNORED_UPLOAD_SEGMENTS = new Set([
    "node_modules",
    ".git",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".output",
    "__pycache__",
    ".pytest_cache",
    ".venv",
    "venv",
    ".cache",
    "coverage",
    ".turbo",
    ".parcel-cache",
    ".DS_Store",
    "Thumbs.db",
    "desktop.ini",
]);

export const CODE_TEXT_EXTENSIONS_RE =
    /\.(txt|csv|json|md|markdown|log|xml|html|htm|css|scss|sass|less|js|jsx|mjs|cjs|ts|tsx|py|java|c|cpp|cc|cxx|h|hpp|cs|go|rs|rb|php|sql|sh|bash|zsh|ps1|yml|yaml|toml|ini|cfg|conf|env\.example|gitignore|editorconfig|dockerfile|makefile)$/i;

const EXTENSIONLESS_TEXT_NAMES = new Set([
    "readme",
    "license",
    "makefile",
    "dockerfile",
    "procfile",
    ".gitignore",
    ".editorconfig",
    ".env.example",
]);

export const SAFE_IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;
export const SAFE_MEDIA_RE = /\.(mp4|webm|mp3|wav)$/i;
export const PDF_RE = /\.pdf$/i;
export const DOCX_RE = /\.docx$/i;
export const ARCHIVE_RE = /\.(zip|tar|rar|gz|tgz|7z)$/i;

function isMissingTableOrColumnError(error) {
    if (!error) return false;
    const msg = String(error.message || "");
    return (
        error.code === "42P01" ||
        error.code === "PGRST205" ||
        error.code === "PGRST202" ||
        /could not find the table/i.test(msg) ||
        /relation .* does not exist/i.test(msg)
    );
}

function hasActiveContentExtension(fileName) {
    if (typeof fileName !== "string") return false;
    return BLOCKED_ACTIVE_EXTENSION_RE.test(fileName.trim());
}

export function isTextCodeFile(fileName) {
    if (typeof fileName !== "string") return false;
    const trimmed = fileName.trim();
    if (!trimmed) return false;
    return (
        CODE_TEXT_EXTENSIONS_RE.test(trimmed) ||
        EXTENSIONLESS_TEXT_NAMES.has(trimmed.toLowerCase())
    );
}

export function getPreviewKind(fileName) {
    if (typeof fileName !== "string") return null;
    const trimmed = fileName.trim();
    if (!trimmed) return null;
    if (DOCX_RE.test(trimmed)) return "docx";
    if (isTextCodeFile(trimmed)) return "text";
    if (SAFE_IMAGE_RE.test(trimmed)) return "image";
    if (PDF_RE.test(trimmed)) return "pdf";
    if (SAFE_MEDIA_RE.test(trimmed)) return "media";
    return null;
}

export function canPreviewFileName(fileName) {
    return getPreviewKind(fileName) !== null;
}

export function getFileCategory(item) {
    if (!item) return "other";
    if (item.type === "folder") return "folder";
    const name = item.name || "";
    if (ARCHIVE_RE.test(name) || item.type === "archive") return "archives";
    if (SAFE_IMAGE_RE.test(name)) return "images";
    if (DOCX_RE.test(name) || PDF_RE.test(name) || /\.(md|markdown|txt|csv|rtf|pptx?|xlsx?)$/i.test(name)) {
        return "docs";
    }
    if (isTextCodeFile(name)) return "code";
    if (SAFE_MEDIA_RE.test(name)) return "media";
    return "other";
}

export function formatFileSize(bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function shouldSkipUploadedPath(relativePath) {
    const normalized = String(relativePath || "").replace(/\\/g, "/");
    const segments = normalized.split("/").filter(Boolean);
    if (segments.length === 0) return true;
    return segments.some((seg) => IGNORED_UPLOAD_SEGMENTS.has(seg));
}

export function makeUniqueFileName(fileName, existingNamesSet) {
    const name = String(fileName || "").trim();
    if (!existingNamesSet || !existingNamesSet.has(name.toLowerCase())) {
        return name;
    }

    const lastDot = name.lastIndexOf(".");
    const hasExt = lastDot > 0 && lastDot < name.length - 1;
    const base = hasExt ? name.slice(0, lastDot) : name;
    const ext = hasExt ? name.slice(lastDot) : "";

    for (let i = 1; i <= 999; i += 1) {
        const candidate = `${base} (${i})${ext}`;
        if (!existingNamesSet.has(candidate.toLowerCase())) {
            return candidate;
        }
    }
    return `${base}-${Date.now()}${ext}`;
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

function isStorageFolderEntry(entry) {
    return entry.id === null || !entry.metadata || entry.metadata.mimetype === undefined;
}

async function listDirectoryAllEntries(storagePrefix) {
    const all = [];
    const pageSize = 100;
    let offset = 0;

    while (offset < 2000) {
        const { data, error } = await supabase.storage.from(BUCKET).list(storagePrefix, {
            limit: pageSize,
            offset,
            sortBy: { column: "name", order: "asc" },
        });
        if (error) {
            return { data: null, error };
        }
        const batch = data || [];
        all.push(...batch);
        if (batch.length < pageSize) break;
        offset += pageSize;
    }

    return { data: all, error: null };
}

/**
 * Recursively walks a folder in Supabase Storage and returns:
 * - files: [{ storagePath, relativePath, name, size, updatedAt, isKeep }]
 * - folders: [relativeFolderPath, ...]
 */
async function walkStorageTree(storageRoot, { includeKeep = false } = {}) {
    const files = [];
    const folders = [];

    async function walk(currentStoragePrefix, currentRelativePrefix, depth) {
        if (depth > MAX_TREE_DEPTH) return null;

        const { data: entries, error } = await listDirectoryAllEntries(currentStoragePrefix);
        if (error) return error;

        for (const entry of entries || []) {
            const check = validateStorageName(entry.name);
            if (check.error) continue;

            const nextStorage = `${currentStoragePrefix}/${check.value}`;
            const nextRelative = currentRelativePrefix
                ? `${currentRelativePrefix}/${check.value}`
                : check.value;

            if (isStorageFolderEntry(entry)) {
                folders.push(nextRelative);
                const nestedErr = await walk(nextStorage, nextRelative, depth + 1);
                if (nestedErr) return nestedErr;
            } else {
                const isKeep = check.value === ".keep";
                if (!isKeep || includeKeep) {
                    files.push({
                        storagePath: nextStorage,
                        relativePath: nextRelative,
                        name: check.value,
                        size: entry.metadata?.size || 0,
                        updatedAt: entry.updated_at || entry.created_at || null,
                        isKeep,
                    });
                }
            }
        }
        return null;
    }

    const err = await walk(storageRoot, "", 0);
    if (err) {
        return { files: [], folders: [], error: err };
    }
    return { files, folders, error: null };
}

// List all files and folders in the current project directory
export async function listProjectFiles(projectId, currentPath = "") {
    const { path: folderPath, error: pathError } = resolveFullPath(projectId, currentPath);
    if (pathError) {
        return { data: [], error: pathError };
    }

    const { data, error } = await listDirectoryAllEntries(folderPath);

    if (error) {
        console.error("Error listing files:", error);
        return { data: [], error };
    }

    const filtered = (data || []).filter((item) => item.name !== ".keep");

    const items = filtered.map((item) => {
        const isFolder = isStorageFolderEntry(item);
        const isZip = ARCHIVE_RE.test(item.name);

        let type = "file";
        if (isFolder) type = "folder";
        else if (isZip) type = "archive";

        const relativePath = currentPath ? `${currentPath}/${item.name}` : item.name;

        return {
            id: item.id || `folder-${relativePath}`,
            name: item.name,
            relativePath,
            type,
            category: isFolder ? "folder" : getFileCategory({ type, name: item.name }),
            size: item.metadata?.size || 0,
            updatedAt: item.updated_at || item.created_at,
            metadata: item.metadata,
        };
    });

    return { data: items, error: null };
}

// List all folders across the project (used for "Move to folder..." picker)
export async function listAllProjectFolders(projectId) {
    const { path: projectRoot, error: pathError } = resolveFullPath(projectId, "");
    if (pathError) {
        return { data: [], error: pathError };
    }

    const { folders, error } = await walkStorageTree(projectRoot, { includeKeep: false });
    if (error) {
        return { data: [], error };
    }
    return { data: folders, error: null };
}

// Search files & folders recursively across the entire project
export async function searchProjectFilesRecursive(projectId, query) {
    const term = String(query || "").trim().toLowerCase();
    if (!term) return { data: [], error: null };

    const { path: projectRoot, error: pathError } = resolveFullPath(projectId, "");
    if (pathError) {
        return { data: [], error: pathError };
    }

    const [{ files, folders, error }, metaRes] = await Promise.all([
        walkStorageTree(projectRoot, { includeKeep: false }),
        getAllProjectFileMetadata(projectId),
    ]);

    if (error) {
        return { data: [], error };
    }

    const metaMap = metaRes.data || new Map();
    const results = [];

    for (const folderPath of folders) {
        const parts = folderPath.split("/");
        const name = parts[parts.length - 1];
        const parentPath = parts.slice(0, -1).join("/");
        if (name.toLowerCase().includes(term) || folderPath.toLowerCase().includes(term)) {
            results.push({
                id: `folder-${folderPath}`,
                name,
                relativePath: folderPath,
                parentPath,
                type: "folder",
                category: "folder",
                size: 0,
                updatedAt: null,
                meta: null,
            });
        }
    }

    for (const file of files) {
        const parts = file.relativePath.split("/");
        const parentPath = parts.slice(0, -1).join("/");
        const meta = metaMap.get(file.relativePath) || null;
        const noteText = (meta?.note || "").toLowerCase();
        const uploaderText = (meta?.uploaderName || "").toLowerCase();

        if (
            file.name.toLowerCase().includes(term) ||
            file.relativePath.toLowerCase().includes(term) ||
            noteText.includes(term) ||
            uploaderText.includes(term)
        ) {
            const type = ARCHIVE_RE.test(file.name) ? "archive" : "file";
            results.push({
                id: `file-${file.relativePath}`,
                name: file.name,
                relativePath: file.relativePath,
                parentPath,
                type,
                category: getFileCategory({ type, name: file.name }),
                size: file.size,
                updatedAt: file.updatedAt,
                meta,
            });
        }
    }

    return { data: results, error: null };
}

// Upload a single file (supports custom targetFileName for "Keep Both" conflict resolution)
export async function uploadProjectFile(
    projectId,
    currentPath,
    file,
    { overwrite = false, fileNameOverride = null } = {}
) {
    if (!file || typeof file.name !== "string") {
        return { data: null, error: new Error("Invalid file provided for upload.") };
    }

    const targetName = fileNameOverride || file.name;

    if (typeof file.size === "number" && file.size > MAX_PROJECT_FILE_BYTES) {
        return {
            data: null,
            error: new Error(
                `File "${targetName}" exceeds the ${Math.round(MAX_PROJECT_FILE_BYTES / (1024 * 1024))} MB size limit.`
            ),
        };
    }

    const nameCheck = validateStorageName(targetName);
    if (nameCheck.error) {
        return { data: null, error: nameCheck.error };
    }

    const { path, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    const result = await supabase.storage.from(BUCKET).upload(path, file, {
        upsert: Boolean(overwrite),
        contentType: getSafeUploadContentType({ name: nameCheck.value, type: file.type }),
    });

    if (
        result.error &&
        !overwrite &&
        (result.error.statusCode === "409" ||
            result.error.status === 409 ||
            /already exists/i.test(result.error.message || ""))
    ) {
        const conflictErr = new Error(
            `A file named "${nameCheck.value}" already exists here.`
        );
        conflictErr.alreadyExists = true;
        return {
            data: null,
            error: conflictErr,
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

async function moveStorageSubtree(oldStoragePath, newStoragePath) {
    const { files, error } = await walkStorageTree(oldStoragePath, { includeKeep: true });
    if (error) return { error };

    if (files.length === 0) {
        return supabase.storage.from(BUCKET).move(`${oldStoragePath}/.keep`, `${newStoragePath}/.keep`);
    }

    const errors = [];
    for (const file of files) {
        const target = `${newStoragePath}/${file.relativePath}`;
        const { error: moveError } = await supabase.storage.from(BUCKET).move(file.storagePath, target);
        if (moveError) errors.push(moveError);
    }

    return { error: errors.length > 0 ? errors[0] : null };
}

// Rename a file or folder (recursive for nested folders)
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

    const oldRelative = currentPath ? `${currentPath}/${oldCheck.value}` : oldCheck.value;
    const newRelative = currentPath ? `${currentPath}/${newCheck.value}` : newCheck.value;

    const moveRes = isFolder
        ? await moveStorageSubtree(oldPath, newPath)
        : await supabase.storage.from(BUCKET).move(oldPath, newPath);

    if (!moveRes.error) {
        await relocateFileMetadata(projectId, oldRelative, newRelative, isFolder);
    }

    return moveRes;
}

// Move a file or folder into another folder within the same project (recursive for folders)
export async function moveProjectItem(projectId, sourceFolder, item, destinationFolder = "") {
    const nameCheck = validateStorageName(item?.name);
    if (nameCheck.error) {
        return { error: nameCheck.error };
    }

    const destCheck = validateStoragePath(destinationFolder);
    if (destCheck.error) {
        return { error: destCheck.error };
    }

    const cleanSource = sourceFolder || "";
    const cleanDest = destCheck.value || "";

    if (cleanSource === cleanDest) {
        return { error: new Error("Item is already in that folder.") };
    }

    const oldRelative = cleanSource ? `${cleanSource}/${nameCheck.value}` : nameCheck.value;
    const newRelative = cleanDest ? `${cleanDest}/${nameCheck.value}` : nameCheck.value;

    if (
        item.type === "folder" &&
        (cleanDest === oldRelative || cleanDest.startsWith(`${oldRelative}/`))
    ) {
        return { error: new Error("Cannot move a folder inside itself.") };
    }

    const { path: oldStoragePath, error: oldErr } = resolveFullPath(projectId, cleanSource, nameCheck.value);
    if (oldErr) return { error: oldErr };

    const { path: newStoragePath, error: newErr } = resolveFullPath(projectId, cleanDest, nameCheck.value);
    if (newErr) return { error: newErr };

    const moveRes =
        item.type === "folder"
            ? await moveStorageSubtree(oldStoragePath, newStoragePath)
            : await supabase.storage.from(BUCKET).move(oldStoragePath, newStoragePath);

    if (!moveRes.error) {
        await relocateFileMetadata(projectId, oldRelative, newRelative, item.type === "folder");
    }

    return moveRes;
}

// Delete a file or an entire nested folder recursively
export async function deleteProjectItem(projectId, currentPath, item) {
    const nameCheck = validateStorageName(item?.name);
    if (nameCheck.error) {
        return { data: null, error: nameCheck.error };
    }

    const { path: targetPath, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    const relativeTarget = currentPath ? `${currentPath}/${nameCheck.value}` : nameCheck.value;

    if (item.type !== "folder") {
        const res = await supabase.storage.from(BUCKET).remove([targetPath]);
        if (!res.error) {
            await removeFileMetadata(projectId, relativeTarget, false);
        }
        return res;
    }

    const { files, error: walkError } = await walkStorageTree(targetPath, { includeKeep: true });
    if (walkError) {
        return { data: null, error: walkError };
    }

    const pathsToDelete = files.map((file) => file.storagePath);
    pathsToDelete.push(`${targetPath}/.keep`);

    const uniquePaths = Array.from(new Set(pathsToDelete));

    // Delete in batches of 100 to stay well within Storage API limits
    for (let i = 0; i < uniquePaths.length; i += 100) {
        const batch = uniquePaths.slice(i, i + 100);
        const { error: removeError } = await supabase.storage.from(BUCKET).remove(batch);
        if (removeError) {
            return { data: null, error: removeError };
        }
    }

    await removeFileMetadata(projectId, relativeTarget, true);
    return { data: uniquePaths, error: null };
}

function triggerBlobDownload(blob, fileName) {
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
}

// Download a single file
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

    triggerBlobDownload(data, nameCheck.value);
    return { error: null };
}

// Download an entire folder (or project root when folderPath === "") as a ZIP archive
export async function downloadFolderAsZip(projectId, folderPath = "", zipName = "project-files.zip", onProgress) {
    const { path: storageRoot, error: pathError } = resolveFullPath(projectId, folderPath);
    if (pathError) {
        return { error: pathError };
    }

    const { files, error: walkError } = await walkStorageTree(storageRoot, { includeKeep: false });
    if (walkError) {
        return { error: walkError };
    }

    if (files.length === 0) {
        return { error: new Error("There are no files in this folder to download.") };
    }

    if (files.length > MAX_ZIP_FILES) {
        return {
            error: new Error(
                `This folder has ${files.length} files (limit ${MAX_ZIP_FILES} per browser ZIP). Download a smaller subfolder instead.`
            ),
        };
    }

    const totalSize = files.reduce((sum, f) => sum + (f.size || 0), 0);
    if (totalSize > MAX_ZIP_TOTAL_BYTES) {
        return {
            error: new Error(
                `Total folder size (${formatFileSize(totalSize)}) exceeds the 100 MB browser ZIP limit. Download smaller subfolders instead.`
            ),
        };
    }

    const zipEntries = {};
    for (let i = 0; i < files.length; i += 1) {
        const entry = files[i];
        onProgress?.({ current: i + 1, total: files.length, fileName: entry.relativePath });
        const { data, error: dlError } = await supabase.storage.from(BUCKET).download(entry.storagePath);
        if (dlError || !data) {
            return { error: dlError || new Error(`Could not download ${entry.relativePath}`) };
        }
        const buffer = await data.arrayBuffer();
        zipEntries[entry.relativePath] = new Uint8Array(buffer);
    }

    const zipped = zipSync(zipEntries, { level: 6 });
    const safeZipName = zipName.endsWith(".zip") ? zipName : `${zipName}.zip`;
    triggerBlobDownload(new Blob([zipped], { type: "application/zip" }), safeZipName);
    return { error: null, fileCount: files.length };
}

// Download a mix of selected files and/or folders as a single ZIP archive
export async function downloadSelectedAsZip(projectId, currentPath, items, zipName = "selected-files.zip", onProgress) {
    if (!Array.isArray(items) || items.length === 0) {
        return { error: new Error("Select at least one file or folder to download.") };
    }

    const collected = [];
    for (const item of items) {
        const nameCheck = validateStorageName(item.name);
        if (nameCheck.error) continue;

        const { path: storageTarget, error: pathErr } = resolveFullPath(
            projectId,
            currentPath,
            nameCheck.value
        );
        if (pathErr) return { error: pathErr };

        if (item.type === "folder") {
            const { files, error: walkErr } = await walkStorageTree(storageTarget, { includeKeep: false });
            if (walkErr) return { error: walkErr };
            for (const f of files) {
                collected.push({
                    storagePath: f.storagePath,
                    zipPath: `${nameCheck.value}/${f.relativePath}`,
                    size: f.size || 0,
                });
            }
        } else {
            collected.push({
                storagePath: storageTarget,
                zipPath: nameCheck.value,
                size: item.size || 0,
            });
        }
    }

    if (collected.length === 0) {
        return { error: new Error("No files found inside the selected items.") };
    }

    if (collected.length > MAX_ZIP_FILES) {
        return {
            error: new Error(`Selection contains ${collected.length} files (max ${MAX_ZIP_FILES} per ZIP).`),
        };
    }

    const totalSize = collected.reduce((sum, f) => sum + f.size, 0);
    if (totalSize > MAX_ZIP_TOTAL_BYTES) {
        return {
            error: new Error(
                `Selection size (${formatFileSize(totalSize)}) exceeds the 100 MB browser ZIP limit.`
            ),
        };
    }

    const zipEntries = {};
    for (let i = 0; i < collected.length; i += 1) {
        const entry = collected[i];
        onProgress?.({ current: i + 1, total: collected.length, fileName: entry.zipPath });
        const { data, error: dlError } = await supabase.storage.from(BUCKET).download(entry.storagePath);
        if (dlError || !data) {
            return { error: dlError || new Error(`Could not download ${entry.zipPath}`) };
        }
        zipEntries[entry.zipPath] = new Uint8Array(await data.arrayBuffer());
    }

    const zipped = zipSync(zipEntries, { level: 6 });
    const safeZipName = zipName.endsWith(".zip") ? zipName : `${zipName}.zip`;
    triggerBlobDownload(new Blob([zipped], { type: "application/zip" }), safeZipName);
    return { error: null, fileCount: collected.length };
}

// Get a temporary signed URL for safe inline media/PDF preview (blocks active web content)
export async function getProjectFilePreviewUrl(projectId, currentPath, fileName) {
    const nameCheck = validateStorageName(fileName);
    if (nameCheck.error) {
        return { data: null, error: nameCheck.error };
    }

    if (hasActiveContentExtension(nameCheck.value)) {
        return {
            data: null,
            error: new Error(
                "Active or executable file types (.svg, .html, .htm, .xhtml, .xml, .js, .mjs) cannot be opened via direct URL."
            ),
        };
    }

    const { path, error: pathError } = resolveFullPath(projectId, currentPath, nameCheck.value);
    if (pathError) {
        return { data: null, error: pathError };
    }

    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 10);
    if (error) {
        return { data: null, error };
    }

    return { data: data.signedUrl, error: null };
}

export async function openProjectFile(projectId, currentPath, fileName) {
    const { data: signedUrl, error } = await getProjectFilePreviewUrl(projectId, currentPath, fileName);
    if (error) {
        console.error("Could not open file:", error);
        return { error };
    }

    const previewWindow = window.open(signedUrl, "_blank", "noopener,noreferrer");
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

// --- Optional Uploader Attribution & File Notes (project_file_meta table) ---
// All metadata calls fail softly when docs/migration_files_metadata.sql has not been run yet.

export async function getAllProjectFileMetadata(projectId) {
    const { data, error } = await supabase
        .from("project_file_meta")
        .select("file_path, note, uploaded_by, updated_at, users(name, avatar_url)")
        .eq("project_id", projectId);

    if (error) {
        if (isMissingTableOrColumnError(error)) {
            return { data: new Map(), unsupported: true, error: null };
        }
        return { data: new Map(), unsupported: false, error };
    }

    const map = new Map();
    for (const row of data || []) {
        map.set(row.file_path, {
            filePath: row.file_path,
            note: row.note || "",
            uploadedBy: row.uploaded_by,
            uploaderName: row.users?.name || null,
            uploaderAvatar: row.users?.avatar_url || null,
            updatedAt: row.updated_at,
        });
    }

    return { data: map, unsupported: false, error: null };
}

export async function upsertFileMetadata(
    projectId,
    relativeFilePath,
    userId,
    note = "",
    { preserveUploader = false } = {}
) {
    if (!projectId || !relativeFilePath || !userId) {
        return { error: null, unsupported: false };
    }

    const cleanNote = String(note || "").trim().slice(0, 200);
    const now = new Date().toISOString();

    if (preserveUploader) {
        const { data: updatedRows, error: updateErr } = await supabase
            .from("project_file_meta")
            .update({ note: cleanNote || null, updated_at: now })
            .eq("project_id", projectId)
            .eq("file_path", relativeFilePath)
            .select("id");

        if (updateErr) {
            if (isMissingTableOrColumnError(updateErr)) {
                return {
                    error: new Error(
                        "File notes require running docs/migration_files_metadata.sql in Supabase first."
                    ),
                    unsupported: true,
                };
            }
            return { error: updateErr, unsupported: false };
        }

        if (Array.isArray(updatedRows) && updatedRows.length > 0) {
            return { error: null, unsupported: false };
        }
    }

    const { error } = await supabase.from("project_file_meta").upsert(
        {
            project_id: projectId,
            file_path: relativeFilePath,
            uploaded_by: userId,
            note: cleanNote || null,
            updated_at: now,
        },
        { onConflict: "project_id,file_path" }
    );

    if (error && isMissingTableOrColumnError(error)) {
        return {
            error: new Error(
                "File notes require running docs/migration_files_metadata.sql in Supabase first."
            ),
            unsupported: true,
        };
    }

    return { error: error || null, unsupported: false };
}

async function removeFileMetadata(projectId, relativePath, isFolder) {
    if (!projectId || !relativePath) return;
    if (!isFolder) {
        await supabase
            .from("project_file_meta")
            .delete()
            .eq("project_id", projectId)
            .eq("file_path", relativePath);
        return;
    }

    const escaped = relativePath.replace(/[\\%_]/g, (c) => `\\${c}`);
    await supabase
        .from("project_file_meta")
        .delete()
        .eq("project_id", projectId)
        .like("file_path", `${escaped}/%`);
}

async function relocateFileMetadata(projectId, oldRelative, newRelative, isFolder) {
    if (!projectId || !oldRelative || !newRelative) return;
    if (!isFolder) {
        await supabase
            .from("project_file_meta")
            .update({ file_path: newRelative, updated_at: new Date().toISOString() })
            .eq("project_id", projectId)
            .eq("file_path", oldRelative);
        return;
    }

    const escaped = oldRelative.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data, error } = await supabase
        .from("project_file_meta")
        .select("id, file_path")
        .eq("project_id", projectId)
        .like("file_path", `${escaped}/%`);

    if (error || !data) return;
    for (const row of data) {
        const suffix = row.file_path.slice(oldRelative.length);
        await supabase
            .from("project_file_meta")
            .update({ file_path: `${newRelative}${suffix}`, updated_at: new Date().toISOString() })
            .eq("id", row.id);
    }
}
