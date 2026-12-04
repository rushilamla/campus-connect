const paths = {
  settings: "M4 7h7m4 0h5M4 17h3m4 0h9 M15 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  location: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  camera: "M3 7h4l2-3h6l2 3h4v14H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  factCheck: "M20 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z M18 16l5 5 M8 10l3 3 5-6",
  profile: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 8 0 0 1 16 0v2",
  bug: "M8 9h8v7a4 4 0 0 1-8 0z M9 9V7a3 3 0 0 1 6 0v2 M8 11l-4-2 M16 11l4-2 M8 14H3 M16 14h5 M8 17l-4 3 M16 17l4 3",
  mail: "M3 5h18v14H3z M3 6l9 7 9-7",
  mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0 M12 18v4 M8 22h8",
  home: "m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z",
  notice: "m3 10 12-3 5-4v16l-5-4-12-1z M6 15l2 6h3l-2-6",
  trend: "m3 17 6-6 4 4 8-10 M15 5h6v6",
  image:
    "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M3 17l5-5 4 4 3-3 6 6 M15 8h.01",
  heart: "M12 20s-9-5.5-9-11a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 5.5-9 11-9 11z",
  reply: "M21 11a8 8 0 0 1-8 8H9l-5 3 1-5a8 8 0 0 1-2-6 9 9 0 0 1 18 0z",
  more: "M4 12h.1 M12 12h.1 M20 12h.1",
  compose: "m14 5 5 5 M4 20l4-1 13-13-4-4L4 15z",
  shield: "m12 2 8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 12l3 3 5-6",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3",
  logOut: "M10 3H4v18h6 M8 12h13 M17 8l4 4-4 4",
  back: "M20 12H4 M10 6l-6 6 6 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 7v5l3 2",
};
export function Icon({
  name,
  size = 20,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3.5 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
