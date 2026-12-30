import { useEffect, useMemo, useRef, useState } from "react";
import mammoth from "mammoth/mammoth.browser";
import FilePreviewModal from "./FilePreviewModal";
import { renderSafeMarkdown, sanitizeHtml } from "./markdown";
import {
    canPreviewFileName,
    createProjectFolder,
    deleteProjectItem,
    downloadFolderAsZip,
    downloadProjectFile,
    downloadSelectedAsZip,
    formatFileSize,
    getAllProjectFileMetadata,
    getPreviewKind,
    getProjectFilePreviewUrl,
    listAllProjectFolders,
    listProjectFiles,
    makeUniqueFileName,
    moveProjectItem,
    openProjectFile,
    readProjectDocxFile,
    readProjectTextFile,
    renameProjectItem,
    searchProjectFilesRecursive,
    shouldSkipUploadedPath,
    uploadProjectFile,
    upsertFileMetadata,
} from "./files";
import { theme } from "../../theme";

const { colors, fonts, shadows } = theme;

const CATEGORY_FILTERS = [
    { id: "all", label: "All" },
    { id: "folder", label: "Folders" },
    { id: "code", label: "Code" },
    { id: "docs", label: "Docs" },
    { id: "images", label: "Images" },
    { id: "archives", label: "Archives" },
];

const SORT_OPTIONS = [
    { id: "name", label: "Folders & Name" },
    { id: "newest", label: "Newest" },
    { id: "size", label: "Largest" },
];

function joinPath(base, sub) {
    const a = String(base || "").replace(/^\/+|\/+$/g, "");
    const b = String(sub || "").replace(/^\/+|\/+$/g, "");
    if (!a) return b;
    if (!b) return a;
    return `${a}/${b}`;
}

function formatShortDate(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Recursively read dropped FileSystemEntry trees (supports dragging whole folders)
async function collectDroppedFiles(dataTransfer) {
    const items = Array.from(dataTransfer?.items || []);
    const entries = items
        .map((item) => (typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null))
        .filter(Boolean);

    if (entries.length === 0) {
        return Array.from(dataTransfer?.files || []).map((file) => ({
            file,
            relativePath: file.webkitRelativePath || file.name,
        }));
    }

    const collected = [];

    async function readEntry(entry, prefix) {
        if (entry.isFile) {
            await new Promise((resolve) => {
                entry.file(
                    (file) => {
                        const rel = prefix ? `${prefix}/${file.name}` : file.name;
                        collected.push({ file, relativePath: rel });
                        resolve();
                    },
                    () => resolve()
                );
            });
            return;
        }

        if (entry.isDirectory) {
            const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (shouldSkipUploadedPath(nextPrefix)) return;

            const reader = entry.createReader();
            const readBatch = () =>
                new Promise((resolve) => {
                    reader.readEntries(
                        (batch) => resolve(batch || []),
                        () => resolve([])
                    );
                });

            while (true) {
                const batch = await readBatch();
                if (batch.length === 0) break;
                for (const child of batch) {
                    await readEntry(child, nextPrefix);
                }
            }
        }
    }

    for (const entry of entries) {
        await readEntry(entry, "");
    }

    return collected;
}

export default function FilesTab({ projectId, userId, membership }) {
    const fileInputRef = useRef(null);
    const folderInputRef = useRef(null);
    const conflictResolverRef = useRef(null);

    const [currentFolder, setCurrentFolder] = useState("");
    const [files, setFiles] = useState([]);
    const [metaMap, setMetaMap] = useState(() => new Map());
    const [metaSupported, setMetaSupported] = useState(true);

    const [loading, setLoading] = useState(true);
    const [uploading, setUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(null);
    const [zipProgress, setZipProgress] = useState(null);
    const [actionLoading, setActionLoading] = useState(false);

    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);

    // Drag & Drop + Upload Note
    const [isDragging, setIsDragging] = useState(false);
    const [uploadNote, setUploadNote] = useState("");

    // Search, Filter & Sort
    const [searchQuery, setSearchQuery] = useState("");
    const [searchScope, setSearchScope] = useState("folder"); // "folder" | "project"
    const [globalResults, setGlobalResults] = useState([]);
    const [globalSearching, setGlobalSearching] = useState(false);
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [sortBy, setSortBy] = useState("name");

    // Selection & Row Menus
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [activeMenuId, setActiveMenuId] = useState(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

    // Inline Rename
    const [renamingId, setRenamingId] = useState(null);
    const [renameValue, setRenameValue] = useState("");

    // Modals: New Folder, Move To, Edit Note, Conflict Resolution, File Preview
    const [showNewFolderModal, setShowNewFolderModal] = useState(false);
    const [newFolderName, setNewFolderName] = useState("");
    const [moveModalItems, setMoveModalItems] = useState(null); // array of items
    const [availableFolders, setAvailableFolders] = useState([]);
    const [moveDest, setMoveDest] = useState("");
    const [loadingFolders, setLoadingFolders] = useState(false);

    const [noteModalItem, setNoteModalItem] = useState(null);
    const [noteDraft, setNoteDraft] = useState("");

    const [conflictPrompt, setConflictPrompt] = useState(null); // { fileName, folderPath, applyToAll }
    const [applyConflictAll, setApplyConflictAll] = useState(false);

    const [preview, setPreview] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewLoadingName, setPreviewLoadingName] = useState("");

    // Auto-rendered README.md card
    const [readmeData, setReadmeData] = useState(null); // { name, html }
    const [readmeCollapsed, setReadmeCollapsed] = useState(false);

    const isMaintainer = membership?.role === "maintainer";
    const canUploadHere = isMaintainer || Boolean(currentFolder);

    function flashNotice(text) {
        setNotice(text);
        window.setTimeout(() => {
            setNotice((curr) => (curr === text ? null : curr));
        }, 4200);
    }

    // Reset state when switching projects
    useEffect(() => {
        setCurrentFolder("");
        setSelectedIds(new Set());
        setSearchQuery("");
        setSearchScope("folder");
        setGlobalResults([]);
        setCategoryFilter("all");
        setPreview(null);
        setReadmeData(null);
        setError(null);
        setNotice(null);
    }, [projectId]);

    async function loadFiles(targetFolder = currentFolder) {
        if (!projectId) return;
        setLoading(true);
        setError(null);
        setSelectedIds(new Set());
        setConfirmDeleteId(null);
        setConfirmBulkDelete(false);

        const [filesRes, metaRes] = await Promise.all([
            listProjectFiles(projectId, targetFolder),
            getAllProjectFileMetadata(projectId),
        ]);

        if (filesRes.error) {
            console.error("Failed to load project files:", filesRes.error);
            setError(filesRes.error.message || "Failed to load files.");
            setFiles([]);
        } else {
            setFiles(filesRes.data || []);
        }

        if (metaRes.unsupported) {
            setMetaSupported(false);
            setMetaMap(new Map());
        } else if (!metaRes.error) {
            setMetaSupported(true);
            setMetaMap(metaRes.data || new Map());
        }

        setLoading(false);
    }

    useEffect(() => {
        loadFiles(currentFolder);
    }, [projectId, currentFolder]);

    // Auto-load README.md whenever the open folder contains one
    useEffect(() => {
        let active = true;
        const readmeItem = files.find(
            (item) => item.type !== "folder" && /^readme\.md$/i.test(item.name)
        );
        if (!readmeItem) {
            setReadmeData(null);
            return undefined;
        }

        readProjectTextFile(projectId, currentFolder, readmeItem.name).then(({ data, error: err }) => {
            if (!active) return;
            if (!err && typeof data === "string") {
                setReadmeData({
                    name: readmeItem.name,
                    html: renderSafeMarkdown(data),
                });
            } else {
                setReadmeData(null);
            }
        });

        return () => {
            active = false;
        };
    }, [projectId, currentFolder, files]);

    // Debounced whole-project search when searchScope === "project"
    useEffect(() => {
        if (searchScope !== "project" || !searchQuery.trim()) {
            setGlobalResults([]);
            setGlobalSearching(false);
            return undefined;
        }

        let active = true;
        const timer = window.setTimeout(async () => {
            setGlobalSearching(true);
            const { data, error: searchErr } = await searchProjectFilesRecursive(projectId, searchQuery);
            if (!active) return;
            if (searchErr) {
                setError(searchErr.message || "Could not search project files.");
                setGlobalResults([]);
            } else {
                setGlobalResults(data || []);
            }
            setGlobalSearching(false);
        }, 280);

        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [projectId, searchQuery, searchScope]);

    // Close three-dot dropdown on outside click
    useEffect(() => {
        function handleGlobalClick() {
            setActiveMenuId(null);
        }
        document.addEventListener("click", handleGlobalClick);
        return () => document.removeEventListener("click", handleGlobalClick);
    }, []);

    function askConflictDecision(fileName, folderPath) {
        return new Promise((resolve) => {
            setApplyConflictAll(false);
            setConflictPrompt({ fileName, folderPath });
            conflictResolverRef.current = resolve;
        });
    }

    function resolveConflictDecision(action) {
        const resolver = conflictResolverRef.current;
        const applyAll = applyConflictAll;
        conflictResolverRef.current = null;
        setConflictPrompt(null);
        setApplyConflictAll(false);
        resolver?.({ action, applyAll });
    }

    async function processUploadQueue(entries) {
        if (!canUploadHere) {
            setError("Open a project folder first to upload files, or ask a maintainer.");
            return;
        }

        const accepted = [];
        let skippedJunk = 0;

        for (const entry of entries) {
            const rel = String(entry.relativePath || entry.file?.name || "").replace(/\\/g, "/");
            if (!entry.file || shouldSkipUploadedPath(rel)) {
                skippedJunk += 1;
                continue;
            }
            accepted.push({ file: entry.file, relativePath: rel });
        }

        if (accepted.length === 0) {
            setError(
                skippedJunk > 0
                    ? `All ${skippedJunk} selected items were skipped (ignored build/dependency files like node_modules or .git).`
                    : "No valid files selected."
            );
            return;
        }

        setUploading(true);
        setError(null);

        let uploadedCount = 0;
        let skippedConflicts = 0;
        let rememberedDecision = null; // "replace" | "keep" | "skip"
        const folderNamesCache = new Map();
        const noteToSave = uploadNote.trim();

        async function getExistingNamesIn(folderPath) {
            if (folderNamesCache.has(folderPath)) return folderNamesCache.get(folderPath);
            const { data } = await listProjectFiles(projectId, folderPath);
            const set = new Set((data || []).map((item) => item.name.toLowerCase()));
            folderNamesCache.set(folderPath, set);
            return set;
        }

        for (let i = 0; i < accepted.length; i += 1) {
            const { file, relativePath } = accepted[i];
            const parts = relativePath.split("/").filter(Boolean);
            const fileName = parts.pop() || file.name;
            const nestedSubfolder = parts.join("/");
            const targetFolder = joinPath(currentFolder, nestedSubfolder);

            setUploadProgress({
                current: i + 1,
                total: accepted.length,
                fileName: nestedSubfolder ? `${nestedSubfolder}/${fileName}` : fileName,
            });

            let finalName = fileName;
            let uploadRes = await uploadProjectFile(projectId, targetFolder, file, {
                overwrite: false,
                fileNameOverride: finalName,
            });

            if (uploadRes.error?.alreadyExists) {
                let decision = rememberedDecision;
                if (!decision) {
                    const choice = await askConflictDecision(fileName, targetFolder);
                    decision = choice.action;
                    if (choice.applyAll) rememberedDecision = decision;
                }

                if (decision === "skip") {
                    skippedConflicts += 1;
                    continue;
                }

                if (decision === "replace" && isMaintainer) {
                    uploadRes = await uploadProjectFile(projectId, targetFolder, file, {
                        overwrite: true,
                        fileNameOverride: finalName,
                    });
                } else {
                    const existingNames = await getExistingNamesIn(targetFolder);
                    finalName = makeUniqueFileName(fileName, existingNames);
                    existingNames.add(finalName.toLowerCase());
                    uploadRes = await uploadProjectFile(projectId, targetFolder, file, {
                        overwrite: false,
                        fileNameOverride: finalName,
                    });
                }
            }

            if (uploadRes.error) {
                console.error("Upload error:", uploadRes.error);
                setError(uploadRes.error.message || `Failed to upload ${fileName}`);
                break;
            }

            uploadedCount += 1;
            const cacheSet = folderNamesCache.get(targetFolder);
            if (cacheSet) cacheSet.add(finalName.toLowerCase());

            if (metaSupported && userId) {
                const relFilePath = joinPath(targetFolder, finalName);
                await upsertFileMetadata(projectId, relFilePath, userId, noteToSave);
            }
        }

        setUploading(false);
        setUploadProgress(null);
        if (uploadedCount > 0) {
            setUploadNote("");
            const parts = [`Uploaded ${uploadedCount} ${uploadedCount === 1 ? "file" : "files"}`];
            if (skippedJunk > 0) parts.push(`skipped ${skippedJunk} ignored junk files`);
            if (skippedConflicts > 0) parts.push(`skipped ${skippedConflicts} duplicates`);
            flashNotice(`${parts.join(" · ")}.`);
        } else if (skippedJunk > 0 || skippedConflicts > 0) {
            flashNotice(
                `No files uploaded (${skippedJunk} ignored, ${skippedConflicts} skipped duplicates).`
            );
        }

        await loadFiles(currentFolder);
    }

    async function handleFileInputChange(event) {
        const picked = Array.from(event.target.files || []).map((file) => ({
            file,
            relativePath: file.webkitRelativePath || file.name,
        }));
        event.target.value = "";
        if (picked.length > 0) {
            await processUploadQueue(picked);
        }
    }

    async function handleDrop(event) {
        event.preventDefault();
        event.stopPropagation();
        setIsDragging(false);
        if (uploading || actionLoading) return;
        const dropped = await collectDroppedFiles(event.dataTransfer);
        if (dropped.length > 0) {
            await processUploadQueue(dropped);
        }
    }

    async function handleCreateFolder(event) {
        event.preventDefault();
        if (!isMaintainer) {
            setError("Only project maintainers can create folders.");
            return;
        }
        const trimmed = newFolderName.trim();
        if (!trimmed) return;

        setActionLoading(true);
        setError(null);
        const { error: folderError } = await createProjectFolder(projectId, currentFolder, trimmed);
        setActionLoading(false);

        if (folderError) {
            console.error("Create folder error:", folderError);
            setError(folderError.message || "Failed to create folder.");
            return;
        }

        setNewFolderName("");
        setShowNewFolderModal(false);
        flashNotice(`Created folder "${trimmed}".`);
        await loadFiles(currentFolder);
    }

    async function handleSaveRename(item) {
        if (!isMaintainer) {
            setError("Only project maintainers can rename items.");
            setRenamingId(null);
            return;
        }
        const trimmed = renameValue.trim();
        if (!trimmed || trimmed === item.name) {
            setRenamingId(null);
            return;
        }

        setActionLoading(true);
        setError(null);
        const { error: renameError } = await renameProjectItem(
            projectId,
            currentFolder,
            item.name,
            trimmed,
            item.type === "folder"
        );
        setActionLoading(false);

        if (renameError) {
            console.error("Rename error:", renameError);
            setError(renameError.message || "Could not rename item.");
            return;
        }

        setRenamingId(null);
        setRenameValue("");
        flashNotice(`Renamed "${item.name}" to "${trimmed}".`);
        await loadFiles(currentFolder);
    }

    async function handleConfirmDelete(item, itemFolder = currentFolder) {
        if (!isMaintainer) {
            setError("Only project maintainers can delete items.");
            return;
        }
        setActionLoading(true);
        setError(null);
        const { error: deleteError } = await deleteProjectItem(projectId, itemFolder, item);
        setActionLoading(false);
        setConfirmDeleteId(null);
        setActiveMenuId(null);

        if (deleteError) {
            console.error("Delete error:", deleteError);
            setError(deleteError.message || "Could not delete item.");
            return;
        }

        flashNotice(`Deleted "${item.name}".`);
        await loadFiles(currentFolder);
    }

    async function handleBulkDelete() {
        if (!isMaintainer) return;
        const targets = files.filter((item) => selectedIds.has(item.id));
        if (targets.length === 0) return;

        setActionLoading(true);
        setError(null);
        let removed = 0;
        for (const item of targets) {
            const { error: delErr } = await deleteProjectItem(projectId, currentFolder, item);
            if (delErr) {
                setError(delErr.message || `Failed to delete ${item.name}`);
                break;
            }
            removed += 1;
        }
        setActionLoading(false);
        setConfirmBulkDelete(false);
        if (removed > 0) {
            flashNotice(`Deleted ${removed} ${removed === 1 ? "item" : "items"}.`);
        }
        await loadFiles(currentFolder);
    }

    async function openMoveModal(items) {
        if (!isMaintainer) return;
        setActiveMenuId(null);
        setMoveModalItems(items);
        setMoveDest(currentFolder ? "" : "");
        setLoadingFolders(true);
        const { data, error: listErr } = await listAllProjectFolders(projectId);
        setLoadingFolders(false);
        if (listErr) {
            setError(listErr.message || "Could not load folders.");
            setMoveModalItems(null);
            return;
        }
        setAvailableFolders(data || []);
    }

    async function handleConfirmMove(event) {
        event.preventDefault();
        if (!isMaintainer || !moveModalItems?.length) return;

        setActionLoading(true);
        setError(null);
        let movedCount = 0;
        for (const item of moveModalItems) {
            const { error: moveErr } = await moveProjectItem(projectId, currentFolder, item, moveDest);
            if (moveErr) {
                setError(moveErr.message || `Could not move ${item.name}.`);
                break;
            }
            movedCount += 1;
        }
        setActionLoading(false);
        setMoveModalItems(null);
        if (movedCount > 0) {
            flashNotice(
                `Moved ${movedCount} ${movedCount === 1 ? "item" : "items"} to ${moveDest ? `/${moveDest}` : "Project Root"}.`
            );
            await loadFiles(currentFolder);
        }
    }

    async function handleSaveNote(event) {
        event.preventDefault();
        if (!noteModalItem || !userId) return;
        setActionLoading(true);
        setError(null);
        const { error: noteErr } = await upsertFileMetadata(
            projectId,
            noteModalItem.relativePath,
            userId,
            noteDraft,
            { preserveUploader: true }
        );
        setActionLoading(false);
        if (noteErr) {
            setError(noteErr.message || "Could not save file note.");
            return;
        }
        setNoteModalItem(null);
        setNoteDraft("");
        flashNotice("File note saved.");
        await loadFiles(currentFolder);
    }

    async function handleDownload(fileName, folderPath = currentFolder) {
        setActiveMenuId(null);
        setError(null);
        const { error: downloadError } = await downloadProjectFile(projectId, folderPath, fileName);
        if (downloadError) {
            console.error("Download error:", downloadError);
            setError(downloadError.message || "Failed to download file.");
        }
    }

    async function handleDownloadFolderZip(folderPath = currentFolder, label = null) {
        setActiveMenuId(null);
        setError(null);
        const zipLabel = label || (folderPath ? folderPath.split("/").pop() : `project-${projectId}`);
        setZipProgress({ current: 0, total: 0, fileName: "Scanning folder..." });
        const { error: zipErr, fileCount } = await downloadFolderAsZip(
            projectId,
            folderPath,
            `${zipLabel}.zip`,
            (progress) => setZipProgress(progress)
        );
        setZipProgress(null);
        if (zipErr) {
            setError(zipErr.message || "Could not generate ZIP archive.");
            return;
        }
        flashNotice(`Downloaded ${zipLabel}.zip (${fileCount} ${fileCount === 1 ? "file" : "files"}).`);
    }

    async function handleDownloadSelectedZip() {
        const targets = files.filter((item) => selectedIds.has(item.id));
        if (targets.length === 0) return;
        setError(null);
        setZipProgress({ current: 0, total: 0, fileName: "Bundling selected files..." });
        const { error: zipErr, fileCount } = await downloadSelectedAsZip(
            projectId,
            currentFolder,
            targets,
            `project-${projectId}-selection.zip`,
            (progress) => setZipProgress(progress)
        );
        setZipProgress(null);
        if (zipErr) {
            setError(zipErr.message || "Could not bundle selected files.");
            return;
        }
        flashNotice(`Downloaded ZIP (${fileCount} ${fileCount === 1 ? "file" : "files"}).`);
    }

    async function handleOpenFile(item, folderPath = currentFolder) {
        setActiveMenuId(null);
        setError(null);

        const kind = getPreviewKind(item.name);
        if (!kind) {
            await handleDownload(item.name, folderPath);
            return;
        }

        if (kind === "docx") {
            setPreviewLoading(true);
            setPreviewLoadingName(item.name);
            const { data, error: readError } = await readProjectDocxFile(projectId, folderPath, item.name);
            if (readError) {
                setPreviewLoading(false);
                setError(readError.message || "Could not read this Word document.");
                return;
            }
            try {
                const result = await mammoth.convertToHtml({ arrayBuffer: data });
                setPreview({
                    kind: "docx",
                    name: item.name,
                    size: item.size || 0,
                    folderPath,
                    html: sanitizeHtml(result.value),
                });
            } catch (conversionError) {
                console.error("Could not preview Word document:", conversionError);
                setError("This Word document could not be previewed. You can still download it.");
            } finally {
                setPreviewLoading(false);
            }
            return;
        }

        if (kind === "text") {
            setPreviewLoading(true);
            setPreviewLoadingName(item.name);
            const { data, error: readError } = await readProjectTextFile(projectId, folderPath, item.name);
            setPreviewLoading(false);
            if (readError) {
                setError(readError.message || "Could not read this text file.");
                return;
            }
            setPreview({
                kind: "text",
                name: item.name,
                size: item.size || 0,
                folderPath,
                content: data,
            });
            return;
        }

        // Inline Image, PDF, or Audio/Video via signed URL (safe raster/media only)
        setPreviewLoading(true);
        setPreviewLoadingName(item.name);
        const { data: signedUrl, error: urlErr } = await getProjectFilePreviewUrl(
            projectId,
            folderPath,
            item.name
        );
        setPreviewLoading(false);
        if (urlErr || !signedUrl) {
            setError(urlErr?.message || "Could not preview this file.");
            return;
        }

        setPreview({
            kind,
            name: item.name,
            size: item.size || 0,
            folderPath,
            url: signedUrl,
        });
    }

    function toggleSelect(id) {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    const breadcrumbSegments = useMemo(() => {
        if (!currentFolder) return [];
        const parts = currentFolder.split("/").filter(Boolean);
        return parts.map((label, idx) => ({
            label,
            path: parts.slice(0, idx + 1).join("/"),
        }));
    }, [currentFolder]);

    const visibleItems = useMemo(() => {
        if (searchScope === "project" && searchQuery.trim()) {
            return globalResults.filter((item) =>
                categoryFilter === "all" ? true : item.category === categoryFilter
            );
        }

        const q = searchQuery.trim().toLowerCase();
        const filtered = files.filter((item) => {
            if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
            if (!q) return true;
            const meta = metaMap.get(item.relativePath);
            return (
                item.name.toLowerCase().includes(q) ||
                (meta?.note || "").toLowerCase().includes(q) ||
                (meta?.uploaderName || "").toLowerCase().includes(q)
            );
        });

        return [...filtered].sort((a, b) => {
            if (a.type === "folder" && b.type !== "folder") return -1;
            if (a.type !== "folder" && b.type === "folder") return 1;
            if (sortBy === "size") return (b.size || 0) - (a.size || 0);
            if (sortBy === "newest") {
                const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
                const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
                return tb - ta;
            }
            return a.name.localeCompare(b.name);
        });
    }, [files, globalResults, searchScope, searchQuery, categoryFilter, sortBy, metaMap]);

    const folderStats = useMemo(() => {
        let totalBytes = 0;
        let folderCount = 0;
        let fileCount = 0;
        for (const item of files) {
            if (item.type === "folder") folderCount += 1;
            else {
                fileCount += 1;
                totalBytes += item.size || 0;
            }
        }
        return { totalBytes, folderCount, fileCount };
    }, [files]);

    const isGlobalSearchActive = searchScope === "project" && searchQuery.trim().length > 0;
    const allVisibleSelected =
        !isGlobalSearchActive &&
        visibleItems.length > 0 &&
        visibleItems.every((item) => selectedIds.has(item.id));

    return (
        <div
            style={{
                ...styles.card,
                ...(isDragging ? styles.cardDragging : {}),
            }}
            onDragOver={(event) => {
                if (!canUploadHere) return;
                event.preventDefault();
                if (!isDragging) setIsDragging(true);
            }}
            onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                    setIsDragging(false);
                }
            }}
            onDrop={handleDrop}
        >
            <style>{`
                @keyframes filesSpin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
                .files-btn-secondary:hover:not(:disabled) {
                    background-color: ${colors.bgHover} !important;
                    border-color: ${colors.borderStrong} !important;
                }
                .files-btn-primary:hover:not(:disabled) {
                    background-color: ${colors.primaryHover} !important;
                }
                .files-row:hover {
                    background-color: ${colors.bgSubtle} !important;
                }
                .files-crumb:hover {
                    background-color: ${colors.bgHover} !important;
                    color: ${colors.textPrimary} !important;
                }
                .files-menu-item:hover {
                    background-color: ${colors.bgHover} !important;
                }
                .files-readme-prose h1 { font-size: 18px; margin: 0 0 10px; color: ${colors.textPrimary}; border-bottom: 1px solid ${colors.borderSubtle}; padding-bottom: 6px; }
                .files-readme-prose h2 { font-size: 15.5px; margin: 14px 0 6px; color: ${colors.textPrimary}; }
                .files-readme-prose h3, .files-readme-prose h4 { font-size: 14px; margin: 12px 0 5px; color: ${colors.textPrimary}; }
                .files-readme-prose p { margin: 0 0 9px; font-size: 13.5px; line-height: 1.6; color: ${colors.textSecondary}; }
                .files-readme-prose ul, .files-readme-prose ol { margin: 0 0 10px; padding-left: 20px; font-size: 13.5px; line-height: 1.55; color: ${colors.textSecondary}; }
                .files-readme-prose code { font-family: ${fonts.mono}; font-size: 12px; background: ${colors.bgSubtle}; border: 1px solid ${colors.borderSubtle}; border-radius: 5px; padding: 1px 5px; color: ${colors.textPrimary}; }
                .files-readme-prose pre { background: ${colors.bgSubtle}; border: 1px solid ${colors.border}; border-radius: 9px; padding: 10px 12px; overflow-x: auto; margin: 0 0 10px; }
                .files-readme-prose pre code { background: none; border: 0; padding: 0; }
                .files-readme-prose a { color: ${colors.textPrimary}; text-decoration: underline; }
            `}</style>

            {/* Drag Overlay Cue */}
            {isDragging && canUploadHere && (
                <div style={styles.dropOverlay}>
                    <div style={styles.dropBadge}>
                        <strong>Drop files or code folders here</strong>
                        <span>
                            Uploading into {currentFolder ? `/${currentFolder}` : "Project Root"} · Automatically skips node_modules &amp; .git
                        </span>
                    </div>
                </div>
            )}

            {/* Top Header: Breadcrumbs + Primary Actions */}
            <div style={styles.topRow}>
                <nav style={styles.breadcrumbs} aria-label="Folder breadcrumbs">
                    <button
                        type="button"
                        onClick={() => {
                            setCurrentFolder("");
                            setSearchScope("folder");
                        }}
                        className="files-crumb"
                        style={{
                            ...styles.crumbBtn,
                            fontWeight: currentFolder ? 500 : 700,
                            color: currentFolder ? colors.textMuted : colors.textPrimary,
                        }}
                    >
                        Root
                    </button>
                    {breadcrumbSegments.map((seg, idx) => {
                        const isLast = idx === breadcrumbSegments.length - 1;
                        return (
                            <span key={seg.path} style={styles.crumbGroup}>
                                <span style={styles.crumbSep} aria-hidden="true">/</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCurrentFolder(seg.path);
                                        setSearchScope("folder");
                                    }}
                                    className="files-crumb"
                                    style={{
                                        ...styles.crumbBtn,
                                        fontWeight: isLast ? 700 : 500,
                                        color: isLast ? colors.textPrimary : colors.textMuted,
                                    }}
                                >
                                    {seg.label}
                                </button>
                            </span>
                        );
                    })}
                </nav>

                <div style={styles.toolbarActions}>
                    {canUploadHere && (
                        <>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={uploading || actionLoading}
                                className="files-btn-primary"
                                style={styles.primaryBtn}
                            >
                                ↑ Upload Files
                            </button>
                            <button
                                type="button"
                                onClick={() => folderInputRef.current?.click()}
                                disabled={uploading || actionLoading}
                                className="files-btn-secondary"
                                style={styles.secondaryBtn}
                                title="Upload an entire folder (skips node_modules & .git)"
                            >
                                Upload Folder
                            </button>
                        </>
                    )}

                    {isMaintainer && (
                        <button
                            type="button"
                            onClick={() => setShowNewFolderModal(true)}
                            disabled={uploading || actionLoading}
                            className="files-btn-secondary"
                            style={styles.secondaryBtn}
                        >
                            + New Folder
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => handleDownloadFolderZip(currentFolder)}
                        disabled={Boolean(zipProgress) || loading || files.length === 0}
                        className="files-btn-secondary"
                        style={styles.secondaryBtn}
                        title="Download this folder as a .zip archive"
                    >
                        {zipProgress ? "Zipping..." : "↓ ZIP"}
                    </button>

                    <button
                        type="button"
                        onClick={() => loadFiles(currentFolder)}
                        disabled={loading}
                        className="files-btn-secondary"
                        style={styles.iconBtn}
                        title="Refresh files"
                        aria-label="Refresh files"
                    >
                        ↻
                    </button>
                </div>
            </div>

            {/* Optional Upload Note Bar + Stats */}
            <div style={styles.subBar}>
                <span style={styles.statsText}>
                    {loading
                        ? "Syncing files..."
                        : `${folderStats.folderCount} ${folderStats.folderCount === 1 ? "folder" : "folders"} · ${folderStats.fileCount} ${folderStats.fileCount === 1 ? "file" : "files"} (${formatFileSize(folderStats.totalBytes)})`}
                </span>
                {canUploadHere && metaSupported && (
                    <input
                        type="text"
                        value={uploadNote}
                        onChange={(e) => setUploadNote(e.target.value)}
                        maxLength={200}
                        placeholder="Optional note for next upload (e.g. Lab 3 fix)..."
                        style={styles.uploadNoteInput}
                    />
                )}
            </div>

            {/* Search, Scope Toggle, Sort & Category Filter Bar */}
            <div style={styles.controlsBar}>
                <div style={styles.searchGroup}>
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                            searchScope === "project"
                                ? "Search across entire project..."
                                : currentFolder
                                  ? `Filter inside /${currentFolder}...`
                                  : "Filter files or folders..."
                        }
                        style={styles.searchInput}
                        aria-label="Search files"
                    />
                    <div style={styles.scopeToggle}>
                        <button
                            type="button"
                            onClick={() => setSearchScope("folder")}
                            style={{
                                ...styles.scopeBtn,
                                ...(searchScope === "folder" ? styles.scopeBtnActive : {}),
                            }}
                        >
                            Folder
                        </button>
                        <button
                            type="button"
                            onClick={() => setSearchScope("project")}
                            style={{
                                ...styles.scopeBtn,
                                ...(searchScope === "project" ? styles.scopeBtnActive : {}),
                            }}
                        >
                            All
                        </button>
                    </div>
                </div>

                {!isGlobalSearchActive && (
                    <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value)}
                        aria-label="Sort files"
                        style={styles.sortSelect}
                    >
                        {SORT_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                                Sort: {opt.label}
                            </option>
                        ))}
                    </select>
                )}
            </div>

            {/* Category Chips */}
            <div style={styles.chipsRow}>
                {CATEGORY_FILTERS.map((chip) => {
                    const active = categoryFilter === chip.id;
                    return (
                        <button
                            key={chip.id}
                            type="button"
                            onClick={() => setCategoryFilter(chip.id)}
                            style={{
                                ...styles.chip,
                                ...(active ? styles.chipActive : {}),
                            }}
                        >
                            {chip.label}
                        </button>
                    );
                })}
            </div>

            {/* Status / Error / Progress Banners */}
            {error && (
                <div role="alert" style={styles.errorBanner}>
                    <span>{error}</span>
                    <button
                        type="button"
                        onClick={() => setError(null)}
                        style={styles.dismissBtn}
                        aria-label="Dismiss error"
                    >
                        ×
                    </button>
                </div>
            )}

            {notice && (
                <div role="status" style={styles.successBanner}>
                    <span>{notice}</span>
                </div>
            )}

            {uploading && (
                <div style={styles.progressBanner}>
                    <div style={styles.miniSpinner} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <strong style={styles.progressTitle}>
                            Uploading {uploadProgress?.current || 1} of {uploadProgress?.total || 1}...
                        </strong>
                        {uploadProgress?.fileName && (
                            <div style={styles.progressSub}>{uploadProgress.fileName}</div>
                        )}
                    </div>
                </div>
            )}

            {zipProgress && (
                <div style={styles.progressBanner}>
                    <div style={styles.miniSpinner} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <strong style={styles.progressTitle}>
                            {zipProgress.total > 0
                                ? `Bundling ZIP (${zipProgress.current}/${zipProgress.total})...`
                                : "Preparing ZIP archive..."}
                        </strong>
                        {zipProgress.fileName && (
                            <div style={styles.progressSub}>{zipProgress.fileName}</div>
                        )}
                    </div>
                </div>
            )}

            {/* Multi-select Bulk Actions Bar */}
            {selectedIds.size > 0 && !isGlobalSearchActive && (
                <div style={styles.bulkBar}>
                    <span style={styles.bulkCount}>
                        {selectedIds.size} selected
                    </span>
                    <div style={styles.bulkActions}>
                        <button
                            type="button"
                            onClick={handleDownloadSelectedZip}
                            disabled={Boolean(zipProgress)}
                            className="files-btn-secondary"
                            style={styles.bulkBtn}
                        >
                            ↓ Download ZIP
                        </button>
                        {isMaintainer && (
                            <button
                                type="button"
                                onClick={() =>
                                    openMoveModal(files.filter((item) => selectedIds.has(item.id)))
                                }
                                disabled={actionLoading}
                                className="files-btn-secondary"
                                style={styles.bulkBtn}
                            >
                                Move to…
                            </button>
                        )}
                        {isMaintainer && !confirmBulkDelete && (
                            <button
                                type="button"
                                onClick={() => setConfirmBulkDelete(true)}
                                disabled={actionLoading}
                                style={styles.bulkDangerBtn}
                            >
                                Delete
                            </button>
                        )}
                        {isMaintainer && confirmBulkDelete && (
                            <div style={styles.inlineConfirm}>
                                <button
                                    type="button"
                                    onClick={handleBulkDelete}
                                    disabled={actionLoading}
                                    style={styles.confirmDangerBtn}
                                >
                                    Confirm Delete
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConfirmBulkDelete(false)}
                                    style={styles.bulkBtn}
                                >
                                    Cancel
                                </button>
                            </div>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedIds(new Set());
                                setConfirmBulkDelete(false);
                            }}
                            style={styles.clearSelBtn}
                        >
                            Clear
                        </button>
                    </div>
                </div>
            )}

            {/* Hidden Native Inputs (no artificial extra modal!) */}
            <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileInputChange}
                style={{ display: "none" }}
            />
            <input
                ref={folderInputRef}
                type="file"
                multiple
                webkitdirectory=""
                directory=""
                onChange={handleFileInputChange}
                style={{ display: "none" }}
            />

            {/* Files List */}
            <div style={styles.listCard}>
                {!loading && !isGlobalSearchActive && visibleItems.length > 0 && (
                    <div style={styles.listHeaderRow}>
                        <label style={styles.selectAllLabel}>
                            <input
                                type="checkbox"
                                checked={allVisibleSelected}
                                onChange={() => {
                                    if (allVisibleSelected) setSelectedIds(new Set());
                                    else setSelectedIds(new Set(visibleItems.map((i) => i.id)));
                                }}
                                style={styles.checkbox}
                            />
                            <span>Name</span>
                        </label>
                        <span style={styles.listHeaderRight}>Size · Actions</span>
                    </div>
                )}

                {loading || globalSearching ? (
                    <div style={styles.empty}>
                        <p style={styles.emptyTitle}>
                            {globalSearching ? "Searching across project folders..." : "Loading project files..."}
                        </p>
                    </div>
                ) : visibleItems.length === 0 ? (
                    <div style={styles.empty}>
                        <p style={styles.emptyTitle}>
                            {searchQuery || categoryFilter !== "all"
                                ? "No matching files or folders."
                                : currentFolder
                                  ? "This folder is empty."
                                  : "No files or folders yet."}
                        </p>
                        <p style={styles.emptySub}>
                            {canUploadHere
                                ? "Drag & drop files or an entire code folder here, or use Upload above."
                                : "Open a folder created by a maintainer to upload files."}
                        </p>
                    </div>
                ) : (
                    visibleItems.map((item) => {
                        const itemFolder = isGlobalSearchActive ? item.parentPath || "" : currentFolder;
                        const itemMeta = item.meta || metaMap.get(item.relativePath) || null;
                        const previewable = item.type !== "folder" && canPreviewFileName(item.name);
                        const isSelected = selectedIds.has(item.id);
                        const canEditNote =
                            metaSupported &&
                            item.type !== "folder" &&
                            (isMaintainer || itemMeta?.uploadedBy === userId || !itemMeta);

                        return (
                            <div
                                key={item.id}
                                className="files-row"
                                style={{
                                    ...styles.itemRow,
                                    ...(isSelected ? styles.itemRowSelected : {}),
                                }}
                            >
                                {!isGlobalSearchActive && (
                                    <input
                                        type="checkbox"
                                        checked={isSelected}
                                        onChange={() => toggleSelect(item.id)}
                                        aria-label={`Select ${item.name}`}
                                        style={styles.checkbox}
                                    />
                                )}

                                <div
                                    style={styles.itemMain}
                                    onClick={() => {
                                        if (renamingId === item.id) return;
                                        if (item.type === "folder") {
                                            setSearchQuery("");
                                            setSearchScope("folder");
                                            setCurrentFolder(item.relativePath);
                                        } else {
                                            handleOpenFile(item, itemFolder);
                                        }
                                    }}
                                    title={
                                        item.type === "folder"
                                            ? "Open folder"
                                            : previewable
                                              ? "Click to preview file"
                                              : "Click to download file"
                                    }
                                >
                                    <div
                                        style={{
                                            ...styles.iconTile,
                                            ...(item.type === "folder" ? styles.iconTileFolder : {}),
                                        }}
                                    >
                                        {item.type === "folder" ? (
                                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                                            </svg>
                                        ) : item.category === "code" ? (
                                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <polyline points="16 18 22 12 16 6" />
                                                <polyline points="8 6 2 12 8 18" />
                                            </svg>
                                        ) : item.category === "images" ? (
                                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <rect x="3" y="3" width="18" height="18" rx="2" />
                                                <circle cx="8.5" cy="8.5" r="1.5" />
                                                <polyline points="21 15 16 10 5 21" />
                                            </svg>
                                        ) : item.type === "archive" ? (
                                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                                                <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                                                <line x1="12" y1="22.08" x2="12" y2="12" />
                                            </svg>
                                        ) : (
                                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                                <polyline points="14 2 14 8 20 8" />
                                                <line x1="16" y1="13" x2="8" y2="13" />
                                                <line x1="16" y1="17" x2="8" y2="17" />
                                            </svg>
                                        )}
                                    </div>

                                    <div style={styles.itemDetails}>
                                        {renamingId === item.id ? (
                                            <div
                                                style={styles.renameRow}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <input
                                                    autoFocus
                                                    value={renameValue}
                                                    disabled={actionLoading}
                                                    onChange={(e) => setRenameValue(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter") handleSaveRename(item);
                                                        if (e.key === "Escape") setRenamingId(null);
                                                    }}
                                                    style={styles.renameInput}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => handleSaveRename(item)}
                                                    disabled={actionLoading}
                                                    style={styles.renameSaveBtn}
                                                >
                                                    Save
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setRenamingId(null)}
                                                    disabled={actionLoading}
                                                    style={styles.renameCancelBtn}
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                        ) : (
                                            <>
                                                <div style={styles.itemNameRow}>
                                                    <span style={styles.itemName}>{item.name}</span>
                                                    {isGlobalSearchActive && item.parentPath && (
                                                        <span style={styles.pathBadge}>/{item.parentPath}</span>
                                                    )}
                                                </div>
                                                <div style={styles.itemMetaRow}>
                                                    <span>
                                                        {item.type === "folder"
                                                            ? "Folder"
                                                            : formatFileSize(item.size)}
                                                    </span>
                                                    {item.updatedAt && (
                                                        <span>· {formatShortDate(item.updatedAt)}</span>
                                                    )}
                                                    {itemMeta?.uploaderName && (
                                                        <span>· by {itemMeta.uploaderName}</span>
                                                    )}
                                                    {itemMeta?.note && (
                                                        <span style={styles.noteChip} title={itemMeta.note}>
                                                            {itemMeta.note}
                                                        </span>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {/* Inline Row Delete Confirmation OR Action Menu */}
                                <div style={styles.itemRight}>
                                    {confirmDeleteId === item.id ? (
                                        <div style={styles.inlineConfirm} onClick={(e) => e.stopPropagation()}>
                                            <button
                                                type="button"
                                                onClick={() => handleConfirmDelete(item, itemFolder)}
                                                disabled={actionLoading}
                                                style={styles.confirmDangerBtn}
                                            >
                                                Delete
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setConfirmDeleteId(null)}
                                                disabled={actionLoading}
                                                style={styles.renameCancelBtn}
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setActiveMenuId(activeMenuId === item.id ? null : item.id);
                                                }}
                                                className="files-btn-secondary"
                                                style={styles.moreBtn}
                                                title="More options"
                                                aria-label={`Options for ${item.name}`}
                                            >
                                                ⋯
                                            </button>

                                            {activeMenuId === item.id && (
                                                <div
                                                    style={styles.dropdownMenu}
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    {previewable && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenFile(item, itemFolder)}
                                                            className="files-menu-item"
                                                            style={styles.dropdownItemBtn}
                                                        >
                                                            Preview
                                                        </button>
                                                    )}
                                                    {item.type !== "folder" ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDownload(item.name, itemFolder)}
                                                            className="files-menu-item"
                                                            style={styles.dropdownItemBtn}
                                                        >
                                                            Download
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleDownloadFolderZip(item.relativePath, item.name)
                                                            }
                                                            className="files-menu-item"
                                                            style={styles.dropdownItemBtn}
                                                        >
                                                            Download ZIP
                                                        </button>
                                                    )}
                                                    {canEditNote && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setNoteModalItem(item);
                                                                setNoteDraft(itemMeta?.note || "");
                                                                setActiveMenuId(null);
                                                            }}
                                                            className="files-menu-item"
                                                            style={styles.dropdownItemBtn}
                                                        >
                                                            {itemMeta?.note ? "Edit Note" : "Add Note"}
                                                        </button>
                                                    )}
                                                    {isMaintainer && !isGlobalSearchActive && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openMoveModal([item])}
                                                            className="files-menu-item"
                                                            style={styles.dropdownItemBtn}
                                                        >
                                                            Move to…
                                                        </button>
                                                    )}
                                                    {isMaintainer && !isGlobalSearchActive && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setRenameValue(item.name);
                                                                setRenamingId(item.id);
                                                                setActiveMenuId(null);
                                                            }}
                                                            className="files-menu-item"
                                                            style={styles.dropdownItemBtn}
                                                        >
                                                            Rename
                                                        </button>
                                                    )}
                                                    {isMaintainer && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setActiveMenuId(null);
                                                                setConfirmDeleteId(item.id);
                                                            }}
                                                            className="files-menu-item"
                                                            style={styles.dropdownDeleteBtn}
                                                        >
                                                            Delete
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {/* Auto-Rendered README.md Card (GitHub-style) */}
            {readmeData && !isGlobalSearchActive && (
                <section style={styles.readmeCard}>
                    <div style={styles.readmeHeader}>
                        <strong style={styles.readmeTitle}>{readmeData.name}</strong>
                        <button
                            type="button"
                            onClick={() => setReadmeCollapsed((c) => !c)}
                            style={styles.readmeToggle}
                        >
                            {readmeCollapsed ? "Show" : "Collapse"}
                        </button>
                    </div>
                    {!readmeCollapsed && (
                        <article
                            className="files-readme-prose"
                            style={styles.readmeBody}
                            dangerouslySetInnerHTML={{ __html: readmeData.html }}
                        />
                    )}
                </section>
            )}

            {/* New Folder Modal */}
            {showNewFolderModal && (
                <div style={styles.modalOverlay} onClick={() => !actionLoading && setShowNewFolderModal(false)}>
                    <div
                        role="dialog"
                        aria-modal="true"
                        style={styles.modalContent}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h4 style={styles.modalTitle}>New Folder</h4>
                        <p style={styles.modalDesc}>
                            Creating inside <strong>{currentFolder ? `/${currentFolder}` : "Project Root"}</strong>
                        </p>
                        <form onSubmit={handleCreateFolder}>
                            <input
                                autoFocus
                                value={newFolderName}
                                onChange={(e) => setNewFolderName(e.target.value)}
                                placeholder="e.g. components"
                                style={styles.modalInput}
                                disabled={actionLoading}
                            />
                            <div style={styles.modalActions}>
                                <button
                                    type="button"
                                    onClick={() => setShowNewFolderModal(false)}
                                    style={styles.secondaryBtn}
                                    disabled={actionLoading}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={!newFolderName.trim() || actionLoading}
                                    style={styles.primaryBtn}
                                >
                                    {actionLoading ? "Creating..." : "Create Folder"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Move to Folder Modal */}
            {moveModalItems && (
                <div style={styles.modalOverlay} onClick={() => !actionLoading && setMoveModalItems(null)}>
                    <div
                        role="dialog"
                        aria-modal="true"
                        style={styles.modalContent}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h4 style={styles.modalTitle}>
                            Move {moveModalItems.length === 1 ? `"${moveModalItems[0].name}"` : `${moveModalItems.length} items`}
                        </h4>
                        <p style={styles.modalDesc}>Choose a destination folder inside this project:</p>
                        <form onSubmit={handleConfirmMove}>
                            {loadingFolders ? (
                                <p style={styles.modalDesc}>Loading folders...</p>
                            ) : (
                                <select
                                    value={moveDest}
                                    onChange={(e) => setMoveDest(e.target.value)}
                                    style={styles.modalInput}
                                    disabled={actionLoading}
                                >
                                    <option value="">/ (Project Root)</option>
                                    {availableFolders
                                        .filter((folderPath) => {
                                            if (folderPath === currentFolder) return false;
                                            return !moveModalItems.some(
                                                (item) =>
                                                    item.type === "folder" &&
                                                    (folderPath === item.relativePath ||
                                                        folderPath.startsWith(`${item.relativePath}/`))
                                            );
                                        })
                                        .map((folderPath) => (
                                            <option key={folderPath} value={folderPath}>
                                                /{folderPath}
                                            </option>
                                        ))}
                                </select>
                            )}
                            <div style={styles.modalActions}>
                                <button
                                    type="button"
                                    onClick={() => setMoveModalItems(null)}
                                    style={styles.secondaryBtn}
                                    disabled={actionLoading}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={loadingFolders || actionLoading || moveDest === currentFolder}
                                    style={styles.primaryBtn}
                                >
                                    {actionLoading ? "Moving..." : "Move Here"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Edit File Note Modal */}
            {noteModalItem && (
                <div style={styles.modalOverlay} onClick={() => !actionLoading && setNoteModalItem(null)}>
                    <div
                        role="dialog"
                        aria-modal="true"
                        style={styles.modalContent}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h4 style={styles.modalTitle}>File Note — {noteModalItem.name}</h4>
                        <p style={styles.modalDesc}>
                            Add a short version or context note visible to teammates.
                        </p>
                        <form onSubmit={handleSaveNote}>
                            <input
                                autoFocus
                                value={noteDraft}
                                maxLength={200}
                                onChange={(e) => setNoteDraft(e.target.value)}
                                placeholder="e.g. Fixed edge case in mergeSort()"
                                style={styles.modalInput}
                                disabled={actionLoading}
                            />
                            <div style={styles.modalActions}>
                                <button
                                    type="button"
                                    onClick={() => setNoteModalItem(null)}
                                    style={styles.secondaryBtn}
                                    disabled={actionLoading}
                                >
                                    Cancel
                                </button>
                                <button type="submit" disabled={actionLoading} style={styles.primaryBtn}>
                                    {actionLoading ? "Saving..." : "Save Note"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Duplicate File Conflict Modal */}
            {conflictPrompt && (
                <div style={styles.modalOverlay}>
                    <div role="dialog" aria-modal="true" style={styles.modalContent}>
                        <h4 style={styles.modalTitle}>File Already Exists</h4>
                        <p style={styles.modalDesc}>
                            <strong>{conflictPrompt.fileName}</strong> already exists in{" "}
                            <strong>{conflictPrompt.folderPath ? `/${conflictPrompt.folderPath}` : "Project Root"}</strong>.
                            How would you like to proceed?
                        </p>
                        <label style={styles.conflictCheckRow}>
                            <input
                                type="checkbox"
                                checked={applyConflictAll}
                                onChange={(e) => setApplyConflictAll(e.target.checked)}
                                style={styles.checkbox}
                            />
                            <span>Apply to remaining conflicts in this upload</span>
                        </label>
                        <div style={styles.modalActions}>
                            <button
                                type="button"
                                onClick={() => resolveConflictDecision("skip")}
                                style={styles.secondaryBtn}
                            >
                                Skip
                            </button>
                            <button
                                type="button"
                                onClick={() => resolveConflictDecision("keep")}
                                style={styles.secondaryBtn}
                            >
                                Keep Both
                            </button>
                            {isMaintainer && (
                                <button
                                    type="button"
                                    onClick={() => resolveConflictDecision("replace")}
                                    style={styles.primaryBtn}
                                >
                                    Replace
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Single File Preview Modal (cleanly outside .map()!) */}
            <FilePreviewModal
                preview={preview}
                loading={previewLoading}
                loadingName={previewLoadingName}
                onClose={() => {
                    setPreview(null);
                    setPreviewLoading(false);
                }}
                onDownload={
                    preview
                        ? () => handleDownload(preview.name, preview.folderPath)
                        : undefined
                }
                onOpenExternal={
                    preview
                        ? () => openProjectFile(projectId, preview.folderPath, preview.name)
                        : undefined
                }
            />
        </div>
    );
}

const styles = {
    card: {
        position: "relative",
        backgroundColor: colors.bgSurface,
        color: colors.textPrimary,
        border: `1px solid ${colors.border}`,
        borderRadius: 14,
        padding: "20px 22px",
        fontFamily: fonts.sans,
        boxShadow: shadows.card,
        transition: "border-color 140ms ease, box-shadow 140ms ease",
    },
    cardDragging: {
        borderColor: colors.primary,
        boxShadow: `0 0 0 3px ${colors.primaryRing}`,
    },
    dropOverlay: {
        position: "absolute",
        inset: 8,
        zIndex: 40,
        borderRadius: 12,
        backgroundColor: "rgba(255, 255, 255, 0.92)",
        border: `2px dashed ${colors.primary}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
    },
    dropBadge: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
        textAlign: "center",
        padding: "16px 24px",
        fontSize: 14,
        color: colors.textPrimary,
    },
    topRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
        marginBottom: 12,
    },
    breadcrumbs: {
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 2,
        minWidth: 0,
    },
    crumbGroup: {
        display: "inline-flex",
        alignItems: "center",
        gap: 2,
    },
    crumbSep: {
        color: colors.textPlaceholder,
        fontSize: 13,
        padding: "0 2px",
    },
    crumbBtn: {
        border: 0,
        background: "transparent",
        padding: "4px 7px",
        borderRadius: 7,
        fontSize: 13.5,
        fontFamily: fonts.sans,
        cursor: "pointer",
        transition: "background-color 120ms ease, color 120ms ease",
    },
    toolbarActions: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
    },
    primaryBtn: {
        minHeight: 34,
        padding: "6px 12px",
        fontSize: 12.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: "#FFFFFF",
        backgroundColor: colors.primary,
        border: `1px solid ${colors.primary}`,
        borderRadius: 8,
        cursor: "pointer",
        boxShadow: shadows.buttonPrimary,
        transition: "all 120ms ease",
    },
    secondaryBtn: {
        minHeight: 34,
        padding: "6px 11px",
        fontSize: 12.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        cursor: "pointer",
        transition: "all 120ms ease",
    },
    iconBtn: {
        width: 34,
        height: 34,
        padding: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 15,
        color: colors.textSecondary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        cursor: "pointer",
    },
    subBar: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        flexWrap: "wrap",
        marginBottom: 12,
    },
    statsText: {
        fontSize: 12,
        color: colors.textMuted,
    },
    uploadNoteInput: {
        flex: "1 1 220px",
        maxWidth: 320,
        minHeight: 30,
        padding: "4px 10px",
        fontSize: 12,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        outline: "none",
    },
    controlsBar: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        flexWrap: "wrap",
        marginBottom: 10,
    },
    searchGroup: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        flex: "1 1 240px",
        minWidth: 0,
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        minHeight: 36,
        padding: "7px 11px",
        fontSize: 13,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        borderRadius: 9,
        outline: "none",
    },
    scopeToggle: {
        display: "inline-flex",
        padding: 2,
        borderRadius: 8,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        flexShrink: 0,
    },
    scopeBtn: {
        border: 0,
        background: "transparent",
        padding: "5px 9px",
        borderRadius: 6,
        fontSize: 11.5,
        fontWeight: 600,
        color: colors.textMuted,
        cursor: "pointer",
        fontFamily: fonts.sans,
    },
    scopeBtnActive: {
        backgroundColor: colors.bgSurface,
        color: colors.textPrimary,
        boxShadow: shadows.card,
    },
    sortSelect: {
        minHeight: 36,
        padding: "6px 10px",
        fontSize: 12.5,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 9,
        outline: "none",
        cursor: "pointer",
    },
    chipsRow: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        overflowX: "auto",
        paddingBottom: 2,
        marginBottom: 12,
    },
    chip: {
        padding: "4px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 500,
        fontFamily: fonts.sans,
        color: colors.textSecondary,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        cursor: "pointer",
        whiteSpace: "nowrap",
    },
    chipActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
        color: "#FFFFFF",
        fontWeight: 600,
    },
    errorBanner: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "9px 12px",
        marginBottom: 12,
        borderRadius: 10,
        backgroundColor: colors.dangerBg,
        border: `1px solid ${colors.dangerBorder}`,
        color: colors.dangerText,
        fontSize: 12.5,
    },
    dismissBtn: {
        border: 0,
        background: "transparent",
        color: colors.dangerText,
        fontSize: 18,
        cursor: "pointer",
        lineHeight: 1,
    },
    successBanner: {
        padding: "9px 12px",
        marginBottom: 12,
        borderRadius: 10,
        backgroundColor: colors.successBg,
        border: `1px solid ${colors.successBorder}`,
        color: colors.success,
        fontSize: 12.5,
        fontWeight: 500,
    },
    progressBanner: {
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 12px",
        marginBottom: 12,
        borderRadius: 10,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
    },
    miniSpinner: {
        width: 16,
        height: 16,
        border: `2px solid ${colors.border}`,
        borderTopColor: colors.primary,
        borderRadius: "50%",
        animation: "filesSpin 0.8s linear infinite",
        flexShrink: 0,
    },
    progressTitle: {
        display: "block",
        fontSize: 12.5,
        color: colors.textPrimary,
    },
    progressSub: {
        fontSize: 11.5,
        color: colors.textMuted,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    bulkBar: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        flexWrap: "wrap",
        padding: "8px 12px",
        marginBottom: 12,
        borderRadius: 10,
        backgroundColor: colors.primarySoft,
        border: `1px solid ${colors.borderStrong}`,
    },
    bulkCount: {
        fontSize: 12.5,
        fontWeight: 600,
        color: colors.textPrimary,
    },
    bulkActions: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
    },
    bulkBtn: {
        minHeight: 30,
        padding: "4px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 7,
        cursor: "pointer",
    },
    bulkDangerBtn: {
        minHeight: 30,
        padding: "4px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        color: colors.danger,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.dangerBorder}`,
        borderRadius: 7,
        cursor: "pointer",
    },
    clearSelBtn: {
        border: 0,
        background: "transparent",
        fontSize: 12,
        color: colors.textMuted,
        cursor: "pointer",
        textDecoration: "underline",
        fontFamily: fonts.sans,
    },
    listCard: {
        border: `1px solid ${colors.border}`,
        borderRadius: 12,
        overflow: "visible",
    },
    listHeaderRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "8px 12px",
        backgroundColor: colors.bgSubtle,
        borderBottom: `1px solid ${colors.border}`,
        borderRadius: "12px 12px 0 0",
        fontSize: 11.5,
        fontWeight: 600,
        color: colors.textMuted,
    },
    selectAllLabel: {
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        cursor: "pointer",
    },
    listHeaderRight: {
        fontSize: 11.5,
        color: colors.textMuted,
    },
    checkbox: {
        accentColor: colors.primary,
        cursor: "pointer",
        flexShrink: 0,
    },
    itemRow: {
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 12px",
        borderBottom: `1px solid ${colors.borderSubtle}`,
        transition: "background-color 110ms ease",
    },
    itemRowSelected: {
        backgroundColor: colors.primarySoft,
    },
    itemMain: {
        display: "flex",
        alignItems: "center",
        gap: 11,
        flex: 1,
        minWidth: 0,
        cursor: "pointer",
    },
    iconTile: {
        width: 34,
        height: 34,
        borderRadius: 9,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        color: colors.textSecondary,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
    },
    iconTileFolder: {
        backgroundColor: colors.primarySoft,
        color: colors.textPrimary,
    },
    itemDetails: {
        minWidth: 0,
        flex: 1,
    },
    itemNameRow: {
        display: "flex",
        alignItems: "center",
        gap: 7,
        minWidth: 0,
        flexWrap: "wrap",
    },
    itemName: {
        fontSize: 13.5,
        fontWeight: 600,
        color: colors.textPrimary,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    pathBadge: {
        fontFamily: fonts.mono,
        fontSize: 11,
        padding: "1px 6px",
        borderRadius: 6,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.border}`,
        color: colors.textMuted,
    },
    itemMetaRow: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        marginTop: 2,
        fontSize: 11.5,
        color: colors.textMuted,
        flexWrap: "wrap",
    },
    noteChip: {
        fontSize: 11,
        padding: "1px 7px",
        borderRadius: 999,
        backgroundColor: colors.bgSubtle,
        border: `1px solid ${colors.borderSubtle}`,
        color: colors.textSecondary,
        maxWidth: 240,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    renameRow: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
    },
    renameInput: {
        padding: "5px 9px",
        fontSize: 13,
        fontFamily: fonts.sans,
        border: `1.5px solid ${colors.primary}`,
        borderRadius: 7,
        outline: "none",
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
    },
    renameSaveBtn: {
        padding: "5px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        backgroundColor: colors.primary,
        color: "#FFFFFF",
        border: 0,
        borderRadius: 7,
        cursor: "pointer",
    },
    renameCancelBtn: {
        padding: "5px 9px",
        fontSize: 12,
        fontWeight: 500,
        fontFamily: fonts.sans,
        backgroundColor: colors.bgSurface,
        color: colors.textSecondary,
        border: `1px solid ${colors.border}`,
        borderRadius: 7,
        cursor: "pointer",
    },
    itemRight: {
        position: "relative",
        flexShrink: 0,
    },
    inlineConfirm: {
        display: "flex",
        alignItems: "center",
        gap: 5,
    },
    confirmDangerBtn: {
        minHeight: 30,
        padding: "4px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: fonts.sans,
        backgroundColor: colors.danger,
        color: "#FFFFFF",
        border: `1px solid ${colors.danger}`,
        borderRadius: 7,
        cursor: "pointer",
    },
    moreBtn: {
        width: 30,
        height: 30,
        borderRadius: 7,
        border: `1px solid transparent`,
        backgroundColor: "transparent",
        color: colors.textMuted,
        fontSize: 16,
        cursor: "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
    },
    dropdownMenu: {
        position: "absolute",
        right: 0,
        top: "calc(100% + 4px)",
        zIndex: 60,
        minWidth: 148,
        padding: 5,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        borderRadius: 10,
        boxShadow: shadows.popover,
        display: "grid",
        gap: 2,
    },
    dropdownItemBtn: {
        width: "100%",
        padding: "7px 10px",
        border: 0,
        borderRadius: 7,
        backgroundColor: "transparent",
        color: colors.textPrimary,
        fontSize: 12.5,
        fontWeight: 500,
        fontFamily: fonts.sans,
        textAlign: "left",
        cursor: "pointer",
    },
    dropdownDeleteBtn: {
        width: "100%",
        padding: "7px 10px",
        border: 0,
        borderRadius: 7,
        backgroundColor: "transparent",
        color: colors.danger,
        fontSize: 12.5,
        fontWeight: 600,
        fontFamily: fonts.sans,
        textAlign: "left",
        cursor: "pointer",
    },
    empty: {
        padding: "36px 20px",
        textAlign: "center",
    },
    emptyTitle: {
        margin: 0,
        fontSize: 14,
        fontWeight: 600,
        color: colors.textSecondary,
    },
    emptySub: {
        margin: "6px 0 0",
        fontSize: 12.5,
        color: colors.textMuted,
    },
    readmeCard: {
        marginTop: 16,
        borderRadius: 12,
        border: `1px solid ${colors.border}`,
        overflow: "hidden",
        backgroundColor: colors.bgSurface,
    },
    readmeHeader: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 14px",
        backgroundColor: colors.bgSubtle,
        borderBottom: `1px solid ${colors.border}`,
    },
    readmeTitle: {
        fontSize: 13,
        fontFamily: fonts.mono,
        color: colors.textPrimary,
    },
    readmeToggle: {
        border: 0,
        background: "transparent",
        fontSize: 12,
        fontWeight: 600,
        color: colors.textSecondary,
        cursor: "pointer",
        textDecoration: "underline",
        fontFamily: fonts.sans,
    },
    readmeBody: {
        padding: "16px 20px",
    },
    modalOverlay: {
        position: "fixed",
        inset: 0,
        zIndex: 1100,
        backgroundColor: colors.overlay,
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
    },
    modalContent: {
        width: "100%",
        maxWidth: 420,
        padding: 22,
        borderRadius: 14,
        backgroundColor: colors.bgSurface,
        border: `1px solid ${colors.border}`,
        boxShadow: shadows.modal,
    },
    modalTitle: {
        margin: "0 0 6px",
        fontSize: 16.5,
        fontWeight: 600,
        color: colors.textPrimary,
    },
    modalDesc: {
        margin: "0 0 14px",
        fontSize: 13,
        color: colors.textMuted,
        lineHeight: 1.45,
    },
    modalInput: {
        width: "100%",
        boxSizing: "border-box",
        minHeight: 40,
        padding: "9px 12px",
        fontSize: 13.5,
        fontFamily: fonts.sans,
        color: colors.textPrimary,
        backgroundColor: colors.bgSurface,
        border: `1.5px solid ${colors.border}`,
        borderRadius: 9,
        outline: "none",
    },
    conflictCheckRow: {
        display: "flex",
        alignItems: "center",
        gap: 8,
        fontSize: 12.5,
        color: colors.textSecondary,
        marginBottom: 14,
        cursor: "pointer",
    },
    modalActions: {
        display: "flex",
        justifyContent: "flex-end",
        gap: 8,
        marginTop: 18,
    },
};
