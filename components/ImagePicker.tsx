"use client";
import { createBrowserClient } from "@supabase/ssr";
import { publish, type Result } from "@/app/actions";
import { url, key } from "@/lib/config";
import type { Profile } from "@/lib/posts";
import { Form } from "./Form";
import { Icon } from "./Icon";
import { createContext, useContext, Fragment, useEffect, useRef, useState } from "react";

const extensions: Record<string, string> = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"};
const Prepare = createContext<(file?: File) => void>(() => {});
type Upload = {file: File; id: string; path: string; ready: Promise<boolean>};

export function PublishForm({kind, profile, children}: {kind: string; profile: Profile; children: React.ReactNode}) {
  const [revision, setRevision] = useState(0);
  const current = useRef<Upload | null>(null);
  function prepare(file?: File) {
    current.current = null;
    if (!file || !extensions[file.type] || file.size > 5242880) return;
    const id = crypto.randomUUID();
    const path = profile.id + "/q-" + id + "." + extensions[file.type];
    const db = createBrowserClient(url!, key!);
    const ready = db.storage.from("post-images").upload(path, file, {contentType:file.type})
      .then(result => !result.error).catch(() => false);
    current.current = {file, id, path, ready};
  }
  async function submit(state: Result, data: FormData, progress?: (label: string)=>void) {
    const file = data.get("image");
    data.delete("image");
    if (file instanceof File && file.size) {
      if (!current.current) prepare(file);
      const upload = current.current;
      if (!upload || !(await upload.ready)) {
        current.current = null;
        return {error: "Image upload failed. Choose a JPEG, PNG or WebP under 5 MB and try again."};
      }
      data.set("submission_id", upload.id);
      data.set("image_path", upload.path);
    }
    progress?.("Checking…");
    return publish(state, data);
  }
  return <Prepare.Provider value={prepare}>
    <Form action={submit} fields={{kind}} className="composer panel"
      onReset={() => { current.current = null; setRevision(value => value + 1); }}>
      <Fragment key={revision}>{children}</Fragment>
    </Form>
  </Prepare.Provider>;
}

export function ImagePicker() {
  const prepare = useContext(Prepare);
  const types = Object.keys(extensions);
  const inputRef = useRef<HTMLInputElement>(null);
  const [filename, setFilename] = useState("");
  useEffect(() => {
    const form = inputRef.current?.form;
    const reset = () => {
      inputRef.current?.setCustomValidity("");
      setFilename("");
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);
  return (
    <label
      className="file-picker"
      title="Attach an image up to 5 MB. Image checks begin on selection."
    >
      <Icon name="image" size={18} />
      <span>{filename || "Photo"}</span>
      <input
        ref={inputRef}
        aria-label="Attach media"
        type="file"
        name="image"
        accept={types.join(",")}
        onChange={({ currentTarget: input }) => {
          const file = input.files?.[0];
          setFilename(file?.name || "");
          let error = "";
          if (file && file.size > 5242880)
            error = "Choose an image up to 5 MB.";
          else if (file && !types.includes(file.type))
            error = "Choose a supported attachment.";
          input.setCustomValidity(error);
          prepare(error ? undefined : file);
          if (error) input.reportValidity();
        }}
      />
    </label>
  );
}
