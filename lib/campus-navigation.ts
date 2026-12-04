export function isMessagesPath(path: string) {
  return /^\/messages(?:\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})?$/i.test(path);
}
