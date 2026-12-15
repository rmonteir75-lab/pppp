// Botao "Baixar app" (PWA) da SM Express.
// - Android/Chrome e computador: usa o prompt nativo (beforeinstallprompt).
// - iPhone/iPad e navegadores sem prompt: mostra instrucoes simples.
// - Se ja estiver instalado (standalone), o botao nao aparece.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'sm-express-instalar-app-oculto-ate';

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

export function setupInstallApp(): void {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
  }
  if (isStandalone()) return;
  try {
    const until = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
    if (until > Date.now()) return;
  } catch {
    /* sem localStorage: segue mostrando */
  }

  let deferred: BeforeInstallPromptEvent | null = null;

  const wrap = document.createElement('div');
  wrap.id = 'sm-instalar-app';
  wrap.style.cssText =
    'position:fixed;left:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:9998;display:flex;align-items:center;gap:2px;filter:drop-shadow(0 6px 18px rgba(0,0,0,.35));font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = '📲 Baixar app';
  btn.setAttribute('aria-label', 'Baixar o aplicativo da SM Express');
  btn.style.cssText =
    'background:#082140;color:#fff;border:2px solid #FAB400;border-radius:999px;padding:11px 18px;font-size:15px;font-weight:700;cursor:pointer;';

  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Ocultar botão de baixar app');
  close.style.cssText =
    'background:#082140;color:#FAB400;border:2px solid #FAB400;border-radius:999px;width:32px;height:32px;font-size:18px;line-height:1;cursor:pointer;';
  close.addEventListener('click', () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now() + 7 * 24 * 60 * 60 * 1000));
    } catch {
      /* ignora */
    }
    wrap.remove();
  });

  wrap.appendChild(btn);
  wrap.appendChild(close);
  document.body.appendChild(wrap);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => wrap.remove());

  btn.addEventListener('click', async () => {
    if (deferred) {
      const promptEvent = deferred;
      deferred = null;
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') wrap.remove();
      return;
    }
    showInstructions();
  });

  function showInstructions(): void {
    document.getElementById('sm-instalar-app-modal')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'sm-instalar-app-modal';
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:9999;background:rgba(4,18,38,.72);display:flex;align-items:center;justify-content:center;padding:18px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';
    const steps = isIOS()
      ? '<li>Toque no botão <b>Compartilhar</b> (quadrado com seta para cima), na parte de baixo do Safari.</li><li>Role e toque em <b>Adicionar à Tela de Início</b>.</li><li>Toque em <b>Adicionar</b>. Pronto: o ícone da SM Express fica na sua tela.</li>'
      : '<li>Toque nos <b>três pontinhos ⋮</b> no canto do Chrome.</li><li>Toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</li><li>Confirme em <b>Instalar</b>. Pronto: o ícone da SM Express fica na sua tela.<br><br>No computador: clique no ícone de instalar na barra de endereço do Chrome/Edge, ou em ⋮ → <b>Salvar e compartilhar → Instalar página como app</b>.</li>';
    overlay.innerHTML =
      '<div style="background:#fff;color:#082140;border-radius:18px;max-width:420px;width:100%;padding:22px;box-shadow:0 18px 50px rgba(0,0,0,.4)">' +
      '<div style="font-size:20px;font-weight:800;margin-bottom:6px">📲 Baixar o app SM Express</div>' +
      '<p style="margin:0 0 12px;font-size:15px">É grátis, não ocupa quase nada e abre direto da tela do celular, como um aplicativo.</p>' +
      `<ol style="margin:0 0 16px;padding-left:22px;font-size:15px;line-height:1.55">${steps}</ol>` +
      '<button type="button" id="sm-instalar-app-fechar" style="width:100%;background:#082140;color:#fff;border:2px solid #FAB400;border-radius:12px;padding:12px;font-size:16px;font-weight:700;cursor:pointer">Entendi</button>' +
      '</div>';
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.remove();
    });
    document.body.appendChild(overlay);
    document.getElementById('sm-instalar-app-fechar')?.addEventListener('click', () => overlay.remove());
  }
}
