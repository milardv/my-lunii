export const LOGIN_PAGE = /* html */ `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#14857a" />
<link rel="icon" href="/favicon.svg" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/manifest.webmanifest" />
<title>Ma Lunii</title>
<style>
  :root { --ease-out: cubic-bezier(0.23, 1, 0.32, 1); }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: #f7f4ee; color: #1f1b16;
    font-family: ui-rounded, "Nunito", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
  .card { width: min(360px, calc(100vw - 32px)); padding: 32px 28px 28px; border-radius: 24px; background: #fff; text-align: center;
    box-shadow: 0 1px 2px rgba(31,27,22,.06), 0 12px 40px rgba(31,27,22,.08);
    opacity: 1; transform: none; transition: opacity 400ms var(--ease-out), transform 400ms var(--ease-out); }
  @starting-style { .card { opacity: 0; transform: translateY(8px) scale(.98); } }
  .logo { width: 64px; height: 64px; margin: 0 auto 16px; border-radius: 18px; display: block; box-shadow: 0 6px 18px rgba(15,111,101,.25); }
  h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: -0.02em; }
  p { margin: 0 0 20px; color: #6e675e; font-size: 14px; }
  input { width: 100%; height: 52px; border: 0; border-radius: 14px; background: #f3efe7; font: inherit; font-size: 22px; text-align: center;
    letter-spacing: .3em; outline: none; box-shadow: inset 0 0 0 2px transparent; transition: box-shadow 160ms ease; }
  input:focus { box-shadow: inset 0 0 0 2px #f2b230; }
  button { margin-top: 12px; width: 100%; height: 48px; border: 0; border-radius: 14px; background: #1f1b16; color: #fff; font: inherit; font-weight: 700;
    font-size: 15px; cursor: pointer; transition: transform 160ms var(--ease-out), opacity 160ms ease; }
  button:active { transform: scale(.97); }
  button:disabled { opacity: .6; }
  .error { height: 20px; margin-top: 10px; font-size: 13px; color: #d9443a; opacity: 0; transition: opacity 200ms ease; }
  .error.show { opacity: 1; }
  .shake { animation: shake 360ms var(--ease-out); }
  @keyframes shake { 20% { transform: translateX(-6px); } 40% { transform: translateX(5px); } 60% { transform: translateX(-3px); } 80% { transform: translateX(2px); } }
  @media (prefers-reduced-motion: reduce) { .shake { animation: none; } }
</style>
</head>
<body>
  <form class="card" id="f">
    <img class="logo" src="/favicon.svg" alt="" />
    <h1>Ma Lunii</h1>
    <p>Entre ton code pour accéder à la bibliothèque.</p>
    <input id="code" type="password" inputmode="numeric" autocomplete="current-password" autofocus aria-label="Code d'accès" />
    <button id="b">Entrer</button>
    <div class="error" id="e" role="alert"></div>
  </form>
<script>
  const f = document.getElementById('f'), c = document.getElementById('code'), b = document.getElementById('b'), e = document.getElementById('e');
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (!c.value) return;
    b.disabled = true; e.classList.remove('show');
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: c.value }) });
      if (r.ok) { localStorage.setItem('my-lunii-token', (await r.json()).token); location.reload(); return; }
      e.textContent = r.status === 429 ? 'Trop d’essais, patiente une minute.' : 'Code incorrect';
    } catch { e.textContent = 'Connexion impossible'; }
    e.classList.add('show'); f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
    c.select(); b.disabled = false;
  });
</script>
</body>
</html>`
