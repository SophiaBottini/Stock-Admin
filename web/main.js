(function () {
  const site = window.SITE || {};
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // Año del pie
  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  // Menú en celular
  const btn = $('.menu'); const menu = $('#menu-movil');
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open)); menu.hidden = !open;
  });
  $$('a', menu).forEach((a) => a.addEventListener('click', () => { btn.setAttribute('aria-expanded', 'false'); menu.hidden = true; }));

  // Demos públicas (solo si están configuradas)
  $$('.demo-link').forEach((a) => {
    const url = site.demos && site.demos[a.dataset.demo];
    if (url) { a.href = url; a.hidden = false; }
  });

  // Contacto directo
  if (site.whatsapp) {
    $('.contact-wa').hidden = false;
    $('[data-wa-direct]').href = `https://wa.me/${site.whatsapp}?text=${encodeURIComponent('Hola, quiero coordinar una demo.')}`;
  }
  if (site.email) {
    $('.contact-mail').hidden = false;
    const m = $('[data-mail]'); m.href = `mailto:${site.email}`; m.textContent = site.email;
  }

  // Los botones "Pedir demo de…" eligen el rubro en el formulario
  if (site.app) $$('[data-app-link]').forEach((a) => { a.href = site.app; a.hidden = false; });
  const form = $('#form-contacto');
  $$('[data-rubro]').forEach((a) => a.addEventListener('click', () => { form.rubro.value = a.dataset.rubro; }));

  // Formulario: arma el mensaje y lo abre en WhatsApp (o por mail)
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('.form-error', form);
    const d = Object.fromEntries(new FormData(form));
    if (!d.nombre.trim() || !d.negocio.trim() || d.telefono.replace(/\D/g, '').length < 8) {
      err.textContent = 'Completá nombre, negocio y un celular con código de área.'; err.hidden = false; return;
    }
    err.hidden = true;
    const text = [
      'Hola, quiero coordinar una demo.',
      `Nombre: ${d.nombre}`, `Negocio: ${d.negocio}`, `Rubro: ${d.rubro}`,
      d.ciudad && `Ciudad: ${d.ciudad}`, `Celular: ${d.telefono}`, d.mensaje && `Mensaje: ${d.mensaje}`,
    ].filter(Boolean).join('\n');
    const done = $('.form-done', form);
    let url = '';
    if (site.whatsapp) url = `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(text)}`;
    else if (site.email) url = `mailto:${site.email}?subject=${encodeURIComponent('Demo · ' + d.negocio)}&body=${encodeURIComponent(text)}`;
    if (url) {
      done.innerHTML = '<strong>¡Gracias!</strong><p>Abrimos ' + (site.whatsapp ? 'WhatsApp' : 'tu correo') + ' con tus datos: solo tenés que enviar el mensaje. Si no se abrió, <a class="link" target="_blank" rel="noopener"></a>.</p>';
      const a = $('a', done); a.href = url; a.textContent = 'tocá acá';
      done.hidden = false;
      try { window.open(url, '_blank', 'noopener'); } catch (_) {}
    } else {
      done.innerHTML = '<strong>¡Gracias!</strong><p>Todavía no cargamos un canal de contacto. Copiá este texto y mandalo:</p><textarea readonly rows="7"></textarea>';
      $('textarea', done).value = text;
      done.hidden = false;
    }
  });
})();
