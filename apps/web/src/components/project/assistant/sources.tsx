export function Sources({ urls }: { urls: string[] }) {
  const sources = [...new Set(urls)].filter((url) => /^https?:\/\//.test(url));
  if (!sources.length) return null;
  return (
    <details className="text-xs">
      <summary className="text-muted-foreground focus-visible:ring-ring cursor-pointer rounded-sm outline-none focus-visible:ring-2">
        Links in reply ({sources.length})
      </summary>
      <ul className="flex flex-col gap-1 py-2">
        {sources.map((url) => (
          <li key={url}>
            <a
              className="break-all underline underline-offset-4"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              {url}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
