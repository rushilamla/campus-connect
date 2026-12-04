type Notice = { id: string; body: string; created_at: string };

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!]$/, "");
const detail = /₹\s*\d[\d,]*(?:\.\d+)?|\b\d{1,2}\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{4}\b/gi;

export function checkWording(message: string, notices: Notice[]) {
  const claims = message.trim().split(/(?<=[.!?])\s+(?=[A-Z\u0900-\u097F])/u).map(original => {
    const wording = normalize(original);
    const template = wording.replace(detail, value => value.startsWith("₹") ? "{amount}" : "{date}");
    const candidates = notices.filter(n => {
      const body = normalize(n.body);
      return body === wording || (template !== wording && body.replace(detail, value =>
        value.startsWith("₹") ? "{amount}" : "{date}") === template);
    }).sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const latest = candidates.filter(n => Date.parse(n.created_at) === Date.parse(candidates[0].created_at));
    const distinct = new Set(latest.map(n => normalize(n.body)));
    const label = distinct.size !== 1 || original.includes("?") ? "Unverified"
      : distinct.has(wording) ? "True" : "False";
    const reason = label === "True" ? "The wording matches the quoted announcement."
      : label === "False" ? "The latest announcement with the same wording gives a different date or amount."
      : "The wording check could not establish this claim from the visible announcements.";
    return { original, label, reason, question: null, evidence: latest.map(n => ({
      notice_id: n.id, excerpt: n.body, issue_date: n.created_at,
    })) };
  });
  return { mode: "wording", claims, summary: claims.some(c => c.label === "False") ? "False"
    : claims.every(c => c.label === "True") ? "True" : "Unverified" };
}
