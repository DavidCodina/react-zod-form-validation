import { highlight } from './highlight'

const SNIPPET = [
  'const userSchema = z.object({',
  "  firstName: z.string().trim().min(1, 'First name is required'),",
  "  lastName: z.string().trim().min(1, 'Last name is required'),",
  '})',
  '',
  'const [state, setState] = useState({',
  "  firstName: '',",
  "  lastName: '',",
  '})',
  '',
  '<Form schema={userSchema} state={state} onSubmit={handleSubmit}>',
  '  <Input',
  '    name="firstName"',
  '    label="First name"',
  '    value={state.firstName}',
  '    onValueChange={(firstName) =>',
  '      setState((state) => ({ ...state, firstName }))}',
  '  />',
  '  <Input',
  '    name="lastName"',
  '    label="Last name"',
  '    value={state.lastName}',
  '    onValueChange={(lastName) =>',
  '      setState((state) => ({ ...state, lastName }))}',
  '  />',
  '  <button type="submit">Submit</button>',
  '</Form>'
]

/* ========================================================================

======================================================================== */

export function CodeSample() {
  return (
    <figure className='overflow-hidden rounded-2xl border border-border bg-card text-card-foreground'>
      <figcaption className='flex items-center justify-between gap-3 border-b border-border px-5 py-3.5'>
        <span className='font-mono text-[11px] font-medium tracking-[0.16em] text-muted-foreground uppercase'>
          The whole wiring
        </span>
        <span className='font-mono text-[11px] text-muted-foreground'>
          profile-form.tsx
        </span>
      </figcaption>

      <pre className='overflow-x-auto px-5 py-5 font-mono text-xs leading-6'>
        <code>
          {SNIPPET.map((line, index) => (
            <span key={index} className='block'>
              {line ? highlight(line) : '\u00A0'}
            </span>
          ))}
        </code>
      </pre>
    </figure>
  )
}
