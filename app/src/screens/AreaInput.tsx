import { MOSUL_AREAS } from '../lib/mosul-areas'

/** Area field: type to search the Mosul neighbourhood list, then pick one. Phone keyboards show the matches. */
export function AreaInput({ value, onChange, name, defaultValue }: { value?: string; onChange?: (v: string) => void; name?: string; defaultValue?: string }) {
  const controlled = value !== undefined
  return <>
    <input name={name} list="mosul-areas" autoComplete="off" placeholder="Type to search, then pick" required
      {...(controlled ? { value, onChange: (e: { target: { value: string } }) => onChange?.(e.target.value) } : { defaultValue })} />
    <datalist id="mosul-areas">{MOSUL_AREAS.map(a => <option key={a} value={a} />)}</datalist>
  </>
}
