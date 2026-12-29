const HIGHLIGHT_RE = /('[^']*'|"[^"]*"|<\/?[A-Za-z][A-Za-z0-9]*|\/>)/g

/* ========================================================================

======================================================================== */

export function highlight(line: string) {
  return line.split(HIGHLIGHT_RE).map((part, index) => {
    if (!part) return null
    const isString = part.startsWith("'") || part.startsWith('"')
    const isTag = part.startsWith('<') || part === '/>'

    return (
      <span
        key={index}
        className={
          isString ? 'text-destructive' : isTag ? 'text-primary' : undefined
        }
      >
        {part}
      </span>
    )
  })
}
