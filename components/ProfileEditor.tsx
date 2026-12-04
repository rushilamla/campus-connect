"use client";
import { useEffect, useRef, useState } from "react";
import { saveProfile } from "@/app/profile/actions";
import type { Person } from "@/lib/profile";
import { ProfileImageField, type ImageDraft } from "./ProfileImageField";

export function ProfileEditor({
  person: current,
  close,
  saved,
  changed,
}: {
  person: Person;
  close: () => void;
  saved: (person: Person) => void;
  changed: (person: Person) => void;
}) {
  const [person] = useState(current);
  const dialog = useRef<HTMLDialogElement>(null);
  const [avatar, setAvatar] = useState<ImageDraft>(),
    [banner, setBanner] = useState<ImageDraft>();
  const [bio, setBio] = useState(person.bio ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="profile-dialog"
      aria-labelledby="profile-editor-title"
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = new FormData(e.currentTarget);
          form.set("revision", person.profile_revision);
          for (const [field, file] of [
            ["avatar_path", avatar],
            ["cover_path", banner],
          ] as const) {
            if (file) form.set(field, file);
            if (file === null) form.set("remove_" + field, "1");
          }
          setBusy(true);
          setError("");
          try {
            const result = await saveProfile(form);
            if ("error" in result) {
              setError(result.error);
              if (result.latest) changed(result.latest);
            } else saved(result.person);
          } catch {
            setError("Could not confirm the save. Your draft is still here.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy} className="stack editor-fields">
          <header className="editor-heading">
            <button type="button" className="quiet" onClick={close}>
              Cancel
            </button>
            <h2 id="profile-editor-title">Edit profile</h2>
            <button className="primary" type="submit">
              {busy ? "Saving…" : "Save"}
            </button>
          </header>
          <div className="editor-images">
            <ProfileImageField
              banner
              path={person.cover_path}
              value={banner}
              onChange={setBanner}
            />
            <ProfileImageField
              path={person.avatar_path}
              value={avatar}
              onChange={setAvatar}
            />
          </div>
          <label>
            Display name
            <input
              name="display_name"
              maxLength={50}
              defaultValue={person.display_name ?? ""}
              placeholder={person.handle}
            />
          </label>
          <label>
            Bio
            <textarea
              name="bio"
              value={bio}
              rows={3}
              onChange={(e) =>
                setBio(Array.from(e.target.value).slice(0, 160).join(""))
              }
            />
            <small>{Array.from(bio).length}/160</small>
          </label>
          <label>
            Location
            <input
              name="location"
              maxLength={80}
              defaultValue={person.location ?? ""}
            />
          </label>
          <label>
            Website
            <input
              type="url"
              name="website"
              maxLength={2048}
              placeholder="https://"
              defaultValue={person.website ?? ""}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </fieldset>
      </form>
    </dialog>
  );
}
