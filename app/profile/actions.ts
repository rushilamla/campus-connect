"use server";
import { after } from "next/server";
import { member } from "@/lib/db";
import { imageFormat } from "@/lib/image-format";
import { revalidatePath } from "next/cache";
import { findPerson, type Person } from "@/lib/profile";

export async function saveProfile(
  form: FormData,
): Promise<{ person: Person } | { error: string; latest?: Person }> {
  const { db, profile } = await member();
  if (profile.status !== "active")
    return { error: "This account cannot edit a profile." };
  const display_name = String(form.get("display_name") ?? "").trim();
  const bio = String(form.get("bio") ?? "").trim();
  const location = String(form.get("location") ?? "").trim();
  let website = String(form.get("website") ?? "").trim();
  if (location.length > 80)
    return { error: "Use up to 80 characters for your location." };
  if (website) {
    try {
      const url = new URL(website);
      if (!["https:", "http:"].includes(url.protocol) || url.href.length > 2048)
        throw new Error();
      website = url.href;
    } catch {
      return { error: "Enter a website starting with https:// or http://." };
    }
  }
  if ([...display_name].length > 50 || [...bio].length > 160)
    return {
      error: "Use up to 50 characters for your name and 160 for your bio.",
    };
  const { data: previous, error: readError } = await db
    .from("profiles")
    .select("avatar_path,cover_path,profile_revision")
    .eq("id", profile.id)
    .single();
  if (readError || !previous)
    return { error: "Your profile could not be loaded." };
  async function conflict() {
    return {
      error:
        "Your profile changed. Reopen the editor to use the latest version.",
      latest: (await findPerson(profile.handle)) ?? undefined,
    };
  }
  if (previous.profile_revision !== form.get("revision")) return conflict();
  const bucket = db.storage.from("profile-images");
  const images: {
    field: "avatar_path" | "cover_path";
    path: string;
    file: File;
    mime: string;
  }[] = [];
  for (const field of ["avatar_path", "cover_path"] as const) {
    const file = form.get(field);
    if (!(file instanceof File) || !file.name) continue;
    if (!file.size || file.size > 2097152)
      return { error: "Choose images up to 2 MB each." };
    const format = imageFormat(
      Buffer.from(await file.slice(0, 12).arrayBuffer()),
    );
    if (!format || format[0] !== file.type)
      return { error: "Choose a JPEG, PNG, or WebP image." };
    images.push({
      field,
      file,
      mime: format[0],
      path: profile.id + "/" + crypto.randomUUID() + "." + format[1],
    });
  }
  const uploaded: string[] = [];
  const paths: Partial<Record<"avatar_path" | "cover_path", string | null>> =
    {};
  for (const field of ["avatar_path", "cover_path"] as const)
    if (form.get("remove_" + field) === "1") paths[field] = null;
  const uploads = await Promise.all(
    images.map(async (image) => {
      const { error } = await bucket.upload(image.path, image.file, {
        contentType: image.mime,
      });
      if (!error) {
        uploaded.push(image.path);
        paths[image.field] = image.path;
      }
      return error;
    }),
  );
  if (uploads.some(Boolean)) {
    if (uploaded.length) await bucket.remove(uploaded);
    return { error: "Image upload failed. Your saved profile is unchanged." };
  }
  const { data, error } = await db
    .from("profiles")
    .update({
      ...paths,
      location: location || null,
      website: website || null,
      display_name: display_name || null,
      bio: bio || null,
      profile_revision: crypto.randomUUID(),
    })
    .eq("id", profile.id)
    .eq("profile_revision", previous.profile_revision)
    .select(
      "id,handle,display_name,bio,location,website,avatar_path,cover_path,created_at,pinned_post_id,profile_revision",
    )
    .maybeSingle();
  if (error) {
    // A lost acknowledgement can follow a committed update. Only clean up
    // uploads after confirming which immutable paths the profile still uses.
    const current = await findPerson(profile.handle).catch(() => null);
    if (current) {
      const unused = uploaded.filter(
        (path) => path !== current.avatar_path && path !== current.cover_path,
      );
      if (unused.length) await bucket.remove(unused);
    }
    return {
      error: "Could not confirm the save. Reopen the editor before retrying.",
      latest: current ?? undefined,
    };
  }
  if (!data) {
    if (uploaded.length) await bucket.remove(uploaded);
    return conflict();
  }
  const replaced = (["avatar_path", "cover_path"] as const).flatMap((field) =>
    field in paths && previous[field] ? [previous[field] as string] : [],
  );
  if (replaced.length)
    after(async () => {
      await bucket.remove(replaced);
    });
  revalidatePath("/profile/" + profile.handle);
  return { person: data as Person };
}

export async function addBio(draft: string) {
  const { db, profile } = await member();
  const bio = draft.trim();
  if (profile.status !== "active" || !bio || Array.from(bio).length > 160)
    return { error: "Enter a bio of up to 160 characters." } as const;
  const { data, error } = await db.from("profiles")
    .update({ bio, profile_revision: crypto.randomUUID() })
    .eq("id", profile.id).or("bio.is.null,bio.eq.\"\"")
    .select("id,handle,display_name,bio,location,website,avatar_path,cover_path,created_at,pinned_post_id,profile_revision")
    .maybeSingle();
  if (error || !data)
    return { error: "Could not add your bio. If it was changed elsewhere, refresh your profile." } as const;
  revalidatePath("/profile/" + profile.handle);
  return { person: data as Person } as const;
}

export async function setProfilePin(
  post: string | null,
  previous: string | null,
) {
  const { db, profile } = await member();
  if (profile.status !== "active")
    return { error: "This account cannot pin posts." };
  let update = db
    .from("profiles")
    .update({ pinned_post_id: post })
    .eq("id", profile.id);
  if (!post && previous) update = update.eq("pinned_post_id", previous);
  const { data, error } = await update.select("id").maybeSingle();
  if (error || !data)
    return {
      error: "Could not update the pin. Refresh your profile and try again.",
    };
  revalidatePath("/profile/" + profile.handle);
  return { error: "" };
}
