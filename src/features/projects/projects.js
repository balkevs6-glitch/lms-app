import { supabase } from "../../supabaseClient";

async function fetchProjectJoinCode(projectId) {
    const { data, error } = await supabase.rpc("get_project_join_code", {
        p_project_id: projectId,
    });
    if (error) return null;
    return typeof data === "string" ? data : null;
}

function isMissingFunctionError(error) {
    if (!error) return false;
    const msg = String(error.message || "");
    return (
        error.code === "PGRST202" ||
        error.code === "42883" ||
        /could not find the function/i.test(msg) ||
        /function .* does not exist/i.test(msg)
    );
}

/**
 * Extracts a 6-12 character uppercase alphanumeric join code from raw input
 * or a pasted invite message (e.g. "Join DSA Lab — Code: XFJ85U").
 */
export function extractJoinCodeFromText(raw) {
    const text = String(raw || "").trim();
    if (!text) return "";

    const compact = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (/^[A-Z0-9]{6,12}$/.test(compact) && !/\s/.test(text)) {
        return compact;
    }

    // Prefer a token immediately after "code:" or "code"
    const labeled = text.match(/code\s*[:#-]?\s*([A-Za-z0-9]{6,12})\b/i);
    if (labeled?.[1]) {
        return labeled[1].toUpperCase();
    }

    // Otherwise prefer an alphanumeric token containing at least one digit (typical join code)
    const tokens = text.match(/\b[A-Za-z0-9]{6,12}\b/g) || [];
    const mixedToken = tokens.find((tok) => /[A-Za-z]/.test(tok) && /\d/.test(tok));
    if (mixedToken) {
        return mixedToken.toUpperCase();
    }

    // Fall back to an all-uppercase 6-12 char token (e.g. "ABCDEF")
    const upperToken = tokens.find((tok) => /^[A-Z0-9]{6,12}$/.test(tok));
    if (upperToken) {
        return upperToken;
    }

    return compact.slice(0, 12);
}

export async function getProject(projectId, userId) {
    const { data: membership, error: membershipError } = await supabase
        .from("project_members")
        .select("role")
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .single();

    if (membershipError) {
        return { data: null, error: membershipError, reason: "membership" };
    }

    const isMaintainer = membership?.role === "maintainer";
    const selectCandidates = isMaintainer
        ? [
              { cols: "id, name, join_code, joins_locked", needsRpcCode: false },
              { cols: "id, name, joins_locked", needsRpcCode: true },
              { cols: "id, name, join_code", needsRpcCode: false },
              { cols: "id, name", needsRpcCode: true },
          ]
        : [
              { cols: "id, name, joins_locked", needsRpcCode: false },
              { cols: "id, name", needsRpcCode: false },
          ];

    let projectRes = { data: null, error: null };
    for (const candidate of selectCandidates) {
        const res = await supabase
            .from("projects")
            .select(candidate.cols)
            .eq("id", projectId)
            .single();

        if (!res.error && res.data) {
            let joinCode = res.data.join_code ?? null;
            if (isMaintainer && candidate.needsRpcCode) {
                joinCode = await fetchProjectJoinCode(projectId);
            }
            projectRes = {
                data: {
                    ...res.data,
                    joins_locked: Boolean(res.data.joins_locked),
                    join_code: isMaintainer ? joinCode : null,
                },
                error: null,
            };
            break;
        }
        projectRes = res;
    }

    if (projectRes.error || !projectRes.data) {
        return { data: null, error: projectRes.error, reason: "project" };
    }

    return { data: { membership, project: projectRes.data }, error: null };
}

export async function getProjectMembers(projectId) {
    const { data, error } = await supabase.rpc("get_project_members", {
        p_project_id: projectId,
    });

    return {
        data: (data || []).map((member) => ({
            role: member.member_role ?? member.role,
            joined_at: member.member_joined_at ?? member.joined_at,
            users: {
                id: member.user_id,
                name: member.member_name ?? member.name,
                avatar_url: member.member_avatar_url ?? member.avatar_url,
            },
        })),
        error,
    };
}

export async function getProjectMemberActivity(projectId) {
    const [postsRes, messagesRes] = await Promise.all([
        supabase
            .from("posts")
            .select("author_id, created_at")
            .eq("project_id", projectId),
        supabase
            .from("messages")
            .select("sender_id, created_at")
            .eq("project_id", projectId),
    ]);

    const activityByUser = new Map();
    const touch = (uid, kind, createdAt) => {
        if (!uid) return;
        const entry = activityByUser.get(uid) || { posts: 0, messages: 0, lastActiveAt: null };
        entry[kind] += 1;
        if (createdAt && (!entry.lastActiveAt || new Date(createdAt) > new Date(entry.lastActiveAt))) {
            entry.lastActiveAt = createdAt;
        }
        activityByUser.set(uid, entry);
    };

    if (!postsRes.error && Array.isArray(postsRes.data)) {
        for (const post of postsRes.data) {
            touch(post.author_id, "posts", post.created_at);
        }
    }
    if (!messagesRes.error && Array.isArray(messagesRes.data)) {
        for (const msg of messagesRes.data) {
            touch(msg.sender_id, "messages", msg.created_at);
        }
    }

    return { data: activityByUser, error: null };
}

export async function removeProjectMember(projectId, userId) {
    return supabase.rpc("remove_project_member", {
        p_project_id: projectId,
        p_user_id: userId,
    });
}

export async function setProjectMemberRole(projectId, userId, role) {
    const { data, error } = await supabase.rpc("set_project_member_role", {
        p_project_id: projectId,
        p_user_id: userId,
        p_role: role,
    });

    if (isMissingFunctionError(error)) {
        return {
            data: null,
            error: {
                message:
                    "Role updates require running docs/migration_project_modal_features.sql in Supabase first.",
            },
        };
    }

    return { data, error };
}

export async function setProjectJoinsLocked(projectId, locked) {
    const { data, error } = await supabase.rpc("set_project_joins_locked", {
        p_project_id: projectId,
        p_locked: Boolean(locked),
    });

    if (isMissingFunctionError(error)) {
        return {
            data: null,
            error: {
                message:
                    "Locking joins requires running docs/migration_project_modal_features.sql in Supabase first.",
            },
        };
    }

    return { data, error };
}

export async function createProject(name, description = null) {
    return supabase.rpc("create_project", {
        p_name: name,
        p_description: description,
    });
}

export async function previewProjectByCode(code) {
    const { data, error } = await supabase.rpc("preview_project_by_code", {
        p_code: code.trim().toUpperCase(),
    });

    if (isMissingFunctionError(error)) {
        return { data: null, error: null, unsupported: true };
    }

    if (error) {
        if (error.message?.includes("No project found")) {
            return { data: null, error: { message: "No project found with that code." }, unsupported: false };
        }
        return { data: null, error, unsupported: false };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
        return { data: null, error: { message: "No project found with that code." }, unsupported: false };
    }

    return { data: row, error: null, unsupported: false };
}

export async function joinProject(code) {
    const { data, error } = await supabase.rpc("join_project", {
        code: code.trim().toUpperCase(),
    });

    if (error?.code === "23505") {
        return {
            data: null,
            error: {
                code: "23505",
                alreadyMember: true,
                message: "You're already a member of this project.",
            },
        };
    }
    if (error?.message?.includes("No project found")) {
        return { data: null, error: { message: "No project found with that code." } };
    }
    if (/not accepting new members|locked/i.test(error?.message || "")) {
        return {
            data: null,
            error: { message: "This project is currently locked and not accepting new members." },
        };
    }

    return { data, error };
}

export async function getUserProjects(userId) {
    let usedRestrictedJoinCodeSelect = false;

    let rows = await supabase
        .from("project_members")
        .select("role, joined_at, projects(id, name, description, join_code, created_by, created_at)")
        .eq("user_id", userId);

    if (rows.error) {
        const restrictedPrimary = await supabase
            .from("project_members")
            .select("role, joined_at, projects(id, name, description, created_by, created_at)")
            .eq("user_id", userId);

        if (!restrictedPrimary.error) {
            rows = restrictedPrimary;
            usedRestrictedJoinCodeSelect = true;
        } else {
            const legacyWithCode = await supabase
                .from("project_members")
                .select("role, projects(id, name, description, join_code, created_by)")
                .eq("user_id", userId);

            if (!legacyWithCode.error) {
                rows = legacyWithCode;
            } else {
                rows = await supabase
                    .from("project_members")
                    .select("role, projects(id, name, description, created_by)")
                    .eq("user_id", userId);
                usedRestrictedJoinCodeSelect = !rows.error;
            }
        }
    }

    if (rows.error || !rows.data || rows.data.length === 0) {
        return rows;
    }

    const validRows = rows.data.filter((row) => row.projects?.id != null);
    const projectIds = validRows.map((row) => row.projects.id);
    const maintainerProjectIds = usedRestrictedJoinCodeSelect
        ? validRows
              .filter((row) => row.role === "maintainer")
              .map((row) => row.projects.id)
        : [];

    const [membersByProject, postsRes, messagesRes, joinCodesByProject] = await Promise.all([
        Promise.all(
            projectIds.map(async (projectId) => {
                const { data, error } = await supabase.rpc("get_project_members", {
                    p_project_id: projectId,
                });
                return { projectId, members: error ? null : data || [] };
            })
        ),
        supabase
            .from("posts")
            .select("project_id, created_at")
            .in("project_id", projectIds)
            .order("created_at", { ascending: false }),
        supabase
            .from("messages")
            .select("project_id, created_at")
            .in("project_id", projectIds)
            .order("created_at", { ascending: false }),
        Promise.all(
            maintainerProjectIds.map(async (projectId) => ({
                projectId,
                joinCode: await fetchProjectJoinCode(projectId),
            }))
        ),
    ]);

    const joinCodeMap = new Map(
        joinCodesByProject.map((entry) => [entry.projectId, entry.joinCode])
    );

    const memberMetaMap = new Map();
    for (const entry of membersByProject) {
        const list = entry.members;
        const count = list && list.length > 0 ? list.length : 1;
        let latestJoin = null;
        if (list) {
            for (const m of list) {
                const ts = m.member_joined_at || m.joined_at;
                if (ts && (!latestJoin || new Date(ts) > new Date(latestJoin))) {
                    latestJoin = ts;
                }
            }
        }
        memberMetaMap.set(entry.projectId, { count, latestJoin });
    }

    const latestActivityMap = new Map();
    const recordActivity = (projectId, timestamp) => {
        if (!projectId || !timestamp) return;
        const prev = latestActivityMap.get(projectId);
        if (!prev || new Date(timestamp) > new Date(prev)) {
            latestActivityMap.set(projectId, timestamp);
        }
    };

    if (!postsRes.error && Array.isArray(postsRes.data)) {
        for (const post of postsRes.data) {
            recordActivity(post.project_id, post.created_at);
        }
    }
    if (!messagesRes.error && Array.isArray(messagesRes.data)) {
        for (const msg of messagesRes.data) {
            recordActivity(msg.project_id, msg.created_at);
        }
    }

    const enriched = validRows.map((row) => {
        const isMaintainer = row.role === "maintainer";
        const proj = {
            ...row.projects,
            join_code: isMaintainer
                ? usedRestrictedJoinCodeSelect
                    ? joinCodeMap.get(row.projects.id) ?? null
                    : row.projects.join_code ?? null
                : null,
        };
        const memberMeta = memberMetaMap.get(proj.id) || { count: 1, latestJoin: null };
        const candidates = [
            proj.created_at,
            row.joined_at,
            memberMeta.latestJoin,
            latestActivityMap.get(proj.id),
        ].filter(Boolean);

        let updatedAt = null;
        for (const ts of candidates) {
            if (!updatedAt || new Date(ts) > new Date(updatedAt)) {
                updatedAt = ts;
            }
        }

        return {
            ...row,
            projects: proj,
            memberCount: memberMeta.count,
            updatedAt,
        };
    });

    return { data: enriched, error: null };
}

export async function getProjectJoinCode(projectId) {
    const rpcCode = await fetchProjectJoinCode(projectId);
    if (rpcCode) {
        return { data: rpcCode, error: null };
    }

    const { data, error } = await supabase
        .from("projects")
        .select("join_code")
        .eq("id", projectId)
        .single();

    if (error) {
        return { data: null, error };
    }

    return { data: data?.join_code || null, error: null };
}

export async function rotateProjectJoinCode(projectId) {
    const { data, error } = await supabase.rpc("rotate_project_join_code", {
        p_project_id: projectId,
    });

    if (isMissingFunctionError(error)) {
        return {
            data: null,
            error: {
                message:
                    "Rotating join codes requires running docs/migration_medium_security_hardening.sql in Supabase first.",
            },
        };
    }

    if (error) {
        return { data: null, error };
    }

    return { data: typeof data === "string" ? data : null, error: null };
}

export async function renameProject(projectId, name) {
    return supabase.rpc("rename_project", {
        p_project_id: projectId,
        p_name: name.trim(),
    });
}

export async function deleteProject(projectId) {
    return supabase.rpc("delete_project", { p_project_id: projectId });
}

export async function leaveProject(projectId) {
    return supabase.rpc("leave_project", { p_project_id: projectId });
}
