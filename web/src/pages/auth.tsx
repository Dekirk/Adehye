import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { post } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Rings } from '../components/art.tsx'
import { Form, Note, useAction } from '../components/ui.tsx'

/** Only paths inside this app are followed after sign-in. */
export function useNext() { const [p] = useSearchParams(); const n = p.get('next') ?? '/'; return /^\/(?![/\\])/.test(n) ? n : '/' }
function Box({ title, children }: { title: string; children: ReactNode }) {
  return <section className="hero" style={{ minHeight: '70vh' }}><Rings className="rings" /><div className="wrap" style={{ position: 'relative' }}><div className="card stack" style={{ maxWidth: 440, padding: 26 }}><h1>{title}</h1>{children}</div></div></section>
}
const Local = ({ code }: { code?: string | null }) => code ? <Note>Local mode, so no email was sent. Your code is <b className="num">{code}</b>.</Note> : null
let pendingCode: string | null = null

export function Login() {
  const { refresh } = useApp(), nav = useNavigate(), next = useNext()
  return <Box title="Welcome back"><Form label="Sign in" onSubmit={async d => { await post('/auth/login', d); const u = await refresh(); nav(u && !u.verified ? '/verify?next=' + encodeURIComponent(next) : u?.roles.length && next === '/' ? '/admin' : next) }}>
    <label className="field">Email or phone<input name="identifier" required autoComplete="username" /></label><label className="field">Password<input name="password" type="password" required autoComplete="current-password" /></label></Form>
    <div className="row between"><Link to={'/register?next=' + encodeURIComponent(next)}>Create an account</Link><Link to="/reset">Forgot password</Link></div></Box>
}
export function Register() {
  const { refresh } = useApp(), nav = useNavigate(), next = useNext()
  return <Box title="Create your account"><Form label="Create account" onSubmit={async d => { const r = await post('/auth/register', { name: d.name, email: d.email, phone: d.phone, password: d.password }); pendingCode = r.devCode ?? null; await refresh(); nav('/verify?next=' + encodeURIComponent(next)) }}>
    <label className="field">Full name<input name="name" required minLength={2} autoComplete="name" /></label><label className="field">Phone<input name="phone" required type="tel" autoComplete="tel" placeholder="024 123 4567" /></label><label className="field">Email<input name="email" required type="email" autoComplete="email" /></label>
    <label className="field">Password<input name="password" required type="password" minLength={10} autoComplete="new-password" /><small>At least 10 characters</small></label><label className="check small"><input type="checkbox" required /><span>I agree to the <Link to="/legal/terms">terms</Link> and <Link to="/legal/privacy">privacy notice</Link></span></label></Form>
    <p>Have an account? <Link to={'/login?next=' + encodeURIComponent(next)}>Sign in</Link></p></Box>
}
export function Verify() {
  const { user, refresh, toast } = useApp(), nav = useNavigate(), next = useNext()
  const [code, setCode] = useState(pendingCode), { busy, error, go } = useAction()
  return <Box title="Check your email"><p>Enter the 6-digit code for {user?.email}.</p><Local code={code} />
    <Form label="Verify" onSubmit={async d => { await post('/auth/verify', { code: d.code }); pendingCode = null; await refresh(); nav(next, { replace: true }) }}><label className="field">Code<input name="code" required inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" /></label></Form>
    {error && <Note alert>{error.message}</Note>}<button className="btn ghost" disabled={busy} onClick={() => go(async () => { const r = await post('/auth/verify/send'); setCode(r.devCode ?? null); toast('New code sent') })}>Send a new code</button></Box>
}
export function Reset() {
  const nav = useNavigate(), { toast } = useApp()
  const [email, setEmail] = useState(''), [code, setCode] = useState<string | null>(null)
  return <Box title="Reset password">{!email ? <Form label="Send code" onSubmit={async d => { const r = await post('/auth/reset/send', { email: d.email }); setCode(r.devCode ?? null); setEmail(d.email) }}><label className="field">Email<input name="email" type="email" required autoComplete="email" /></label></Form>
    : <><p>If {email} has an account, a code is on its way.</p><Local code={code} /><Form label="Save new password" onSubmit={async d => { await post('/auth/reset', { email, code: d.code, password: d.password }); toast('Password changed. Sign in.'); nav('/login') }}><label className="field">Code<input name="code" required inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" /></label><label className="field">New password<input name="password" type="password" required minLength={10} autoComplete="new-password" /></label></Form></>}</Box>
}
