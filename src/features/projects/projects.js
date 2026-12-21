import { supabase } from "../../supabaseClient";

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

    const { data: project, error: projectError } = await supabase
        .from("projects")
        .select("id, name, join_code")
        .eq("id", projectId)
        .single();

    if (projectError) {
        return { data: null, error: projectError, reason: "project" };
    }

    return { data: { membership, project }, error: null };
}

export async function getProjectMembers(projectId) {
    const { data, error } = await supabase.rpc("get_project_members", {
        p_project_id: projectId,
    });

    return {
        data: (data || []).map((member) => ({
            role: member.member_role,
            joined_at: member.member_joined_at,
            users: {
                id: member.user_id,
                name: member.member_name,
                avatar_url: member.member_avatar_url,
            },
        })),
        error,
    };
}

export async function removeProjectMember(projectId, userId) {
    return supabase.rpc("remove_project_member", {
        p_project_id: projectId,
        p_user_id: userId,
    });
}

export async function createProject(name, description = null) {
    return supabase.rpc("create_project", {
        p_name: name,
        p_description: description,
    });
}

export async function joinProject(code) {
    const { data, error } = await supabase.rpc("join_project", {
        code: code.trim().toUpperCase(),
    });

    if (error?.code === "23505") {
        return { data: null, error: { message: "You're already in this project." } };
    }
    if (error?.message?.includes("No project found")) {
        return { data: null, error: { message: "No project found with that code." } };
    }

    return { data, error };
}

export async function getUserProjects(userId) {
    const primary = await supabase
        .from("project_members")
        .select("role, joined_at, projects(id, name, description, join_code, created_by, created_at)")
        .eq("user_id", userId);

    const rows = primary.error
        ? await supabase
              .from("project_members")
              .select("role, projects(id, name, description, join_code, created_by)")
              .eq("user_id", userId)
        : primary;

    if (rows.error || !rows.data || rows.data.length === 0) {
        return rows;
    }

    const validRows = rows.data.filter((row) => row.projects?.id != null);
    const projectIds = validRows.map((row) => row.projects.id);

    const [membersByProject, postsRes, messagesRes] = await Promise.all([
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
    ]);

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
        const proj = row.projects;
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
            memberCount: memberMeta.count,
            updatedAt,
        };
    });

    return { data: enriched, error: null };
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
