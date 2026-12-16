// The business behind Nkukɔ Fie Pro, shown on the Privacy Policy, Terms and account-deletion pages.
// Edit these lines to change the details everywhere.
window.OPERATOR = {
  company: 'BrandsMedia GH',
  app: 'Nkukɔ Fie Pro',
  country: 'Ghana',
  email: 'josmormkt@gmail.com',
  phone: '+233500282627',
  whatsapp: '233500282627',
  updated: '16 December 2026',
};
document.addEventListener('DOMContentLoaded', function () {
  var o = window.OPERATOR;
  document.querySelectorAll('[data-op]').forEach(function (el) {
    var k = el.getAttribute('data-op');
    if (k === 'email') { el.textContent = o.email; el.href = 'mailto:' + o.email; }
    else if (k === 'phone') { el.textContent = o.phone; el.href = 'tel:' + o.phone; }
    else if (k === 'whatsapp') { el.href = 'https://wa.me/' + o.whatsapp; }
    else el.textContent = o[k];
  });
});
