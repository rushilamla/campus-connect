import Link from "next/link";
import type { TrendData } from "@/lib/trending";
import { feedUrl } from "./feed-state";
import { TimelineSkeleton } from "./TimelineSkeleton";

export function Trending({ topic, data, failed, retry }: {
  topic?: string; data?: TrendData; failed: boolean; retry: () => void;
}) {
  const trends = data && "trends" in data ? data.trends : [];
  const threads = data && "threads" in data ? data.threads : [];
  return (
    <div className="timeline-results">
      <section className="trend-heading">
        {topic && <><Link href="/?tab=trending" className="text-link">All trends</Link><h2>{topic}</h2></>}
        <span className="muted">Past 24 hours</span>
      </section>
      {failed && <p className="panel" role="status">Trends could not load.{" "}
        <button className="quiet" onClick={retry}>Retry</button>
      </p>}
      {!data && !failed && <TimelineSkeleton />}
      {data && (topic ? (
        <>
          {threads.slice(0, 10).map(thread =>
            <Link className="trend-row" key={thread.post_id} href={"/post/" + thread.post_id}>
              <strong>@{thread.handle}</strong>
              <p>{thread.post_body}</p>
              {thread.reply_preview && <blockquote><small>Matching reply</small>{thread.reply_preview}</blockquote>}
            </Link>
          )}
          {!threads.length && <p className="empty">No matching threads on this page.</p>}
          {threads.length > 10 && <Link className="older" href={feedUrl("trending", threads[9].latest_at + "~" + threads[9].post_id, topic)}>Older matches</Link>}
        </>
      ) : trends.length ? (
        <ol className="trend-list">
          {trends.map((trend, i) => <li key={trend.keyword}>
            <Link className="trend-row" href={feedUrl("trending", undefined, trend.keyword)} prefetch={false}>
              <span className="trend-rank" aria-hidden="true">{i + 1}</span>
              <span><strong>{trend.keyword}</strong><small>
                {trend.post_count} {trend.post_count === 1 ? "post" : "posts"} · {trend.reply_count} {trend.reply_count === 1 ? "reply" : "replies"}
              </small></span>
            </Link>
          </li>)}
        </ol>
      ) : <p className="empty">No campus topics are trending yet.</p>)}
    </div>
  );
}
