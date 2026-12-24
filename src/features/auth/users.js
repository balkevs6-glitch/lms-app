import { supabase } from "../../supabaseClient";

export async function getUserProfile(userId) {
    return supabase
        .from("users")
        .select("id, name, is_active, avatar_url")
        .eq("id", userId)
        .single();
}

export async function searchUsers(searchTerm) {
    const term = searchTerm.trim();
    if (!term) return { data: [], error: null };

    return supabase
        .from("users")
        .select("id, name, avatar_url, is_active")
        .ilike("name", `%${term}%`)
        .eq("is_active", true)
        .order("name", { ascending: true })
        .limit(20);
}

export async function updateUserName(userId, name) {
    return supabase
        .from("users")
        .update({ name })
        .eq("id", userId);
}

export const AVATAR_MIME_TO_EXT = Object.freeze({
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
});

export const AVATAR_ACCEPT = Object.keys(AVATAR_MIME_TO_EXT).join(",");
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export function validateAvatarFile(file) {
    if (!file) {
        return { valid: false, error: "Please select a JPG, PNG, WebP, or GIF image." };
    }

    const mime = typeof file.type === "string" ? file.type.toLowerCase().trim() : "";
    if (mime === "image/svg+xml" || !Object.prototype.hasOwnProperty.call(AVATAR_MIME_TO_EXT, mime)) {
        return { valid: false, error: "Unsupported file type. Please choose a JPG, PNG, WebP, or GIF image." };
    }

    if (typeof file.size !== "number" || file.size <= 0) {
        return { valid: false, error: "Selected image file is empty." };
    }

    if (file.size > AVATAR_MAX_BYTES) {
        return { valid: false, error: "Image must be under 2 MB." };
    }

    return { valid: true, mime, ext: AVATAR_MIME_TO_EXT[mime], error: null };
}

export async function uploadAvatar(userId, file) {
    const validation = validateAvatarFile(file);
    if (!validation.valid) {
        return { error: new Error(validation.error) };
    }

    const { mime, ext } = validation;
    const path = `avatars/${userId}.${ext}`;
    const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, file, { upsert: true, contentType: mime });
    if (uploadError) return { error: uploadError };

    const { data } = supabase.storage.from("avatars").getPublicUrl(path);
    const avatarUrl = data.publicUrl + "?t=" + Date.now(); // cache-bust

    const { data: updatedUser, error: updateError } = await supabase
        .from("users")
        .update({ avatar_url: avatarUrl })
        .eq("id", userId)
        .select("id, avatar_url")
        .maybeSingle();

    if (updateError) return { error: updateError };
    if (!updatedUser) {
        return {
            error: new Error("Avatar was uploaded, but your profile could not be updated."),
        };
    }

    return { error: null, url: updatedUser.avatar_url };
}
