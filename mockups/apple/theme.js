const r=document.documentElement,g=(k,d)=>localStorage.getItem('mock-'+k)||d;
function apply(){const t=g('t','green'),m=g('m','auto');r.dataset.t=t;m==='auto'?r.removeAttribute('data-m'):r.dataset.m=m;
document.querySelectorAll('.theme button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===t));
document.querySelectorAll('.modes button').forEach(b=>b.classList.toggle('on',b.dataset.m===m));}
addEventListener('DOMContentLoaded',()=>{document.addEventListener('click',e=>{const b=e.target.closest('[data-t],[data-m]');if(!b)return;
b.dataset.t&&localStorage.setItem('mock-t',b.dataset.t);b.dataset.m&&localStorage.setItem('mock-m',b.dataset.m);apply()});apply()});
