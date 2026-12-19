/** v5 视图统一入口：账户菜单、详情抽屉触发与按页模块加载。 */
import './terminalHome';
import './terminalNews';
import './terminalLibrary';
import { v5Data } from "./terminalV5Data";
import { renderNewsDrawerById, renderNewsDrawer, renderProjectDrawer } from './terminalDetail';

function initAccountMenu(): void {
  const card = document.getElementById('personCard');
  const menu = document.getElementById('accountMenu');
  if (!card || !menu) return;
  const close = (restoreFocus = false) => {
    if (menu.hidden) return;
    menu.hidden = true;
    card.setAttribute('aria-expanded', 'false');
    if (restoreFocus) card.focus({ preventScroll: true });
  };
  card.addEventListener('click', () => {
    const opening = menu.hidden;
    menu.hidden = !opening;
    card.setAttribute('aria-expanded', String(opening));
    if (opening) menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  });
  menu.addEventListener('keydown', (event) => {
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const current = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
    if (event.key === 'Tab') { close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? 0
        : event.key === 'End' ? items.length - 1
          : event.key === 'ArrowDown' ? Math.min(items.length - 1, current + 1) : Math.max(0, current - 1);
      items[next]?.focus({ preventScroll: true });
    }
  });
  document.addEventListener('click', (event) => {
    if (!menu.hidden && !menu.contains(event.target as Node) && !card.contains(event.target as Node)) close();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
}

function initDetailTriggers(): void {
  const localeBase = () => document.documentElement.lang.toLowerCase().startsWith('en') || document.querySelector('[data-nx-lang="en"]')
    ? '/en' : '';
  const goDomain = (slug: string) => { window.location.href = `${localeBase()}/?prefix=${encodeURIComponent(slug)}#domains`; };
  const goGeo = (slug: string) => { window.location.href = `${localeBase()}/?geo=${encodeURIComponent(slug)}#domains`; };
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const domain = target.closest<HTMLElement>('[data-nx-to-domain]');
    if (domain?.dataset.nxToDomain) { goDomain(domain.dataset.nxToDomain); return; }
    const geo = target.closest<HTMLElement>('[data-nx-to-geo]');
    if (geo?.dataset.nxToGeo) { goGeo(geo.dataset.nxToGeo); return; }
    const story = target.closest<HTMLElement>('[data-news-id]');
    if (story) {
      const item = v5Data()?.news.find((n) => n.id === story.dataset.newsId);
      if (item) renderNewsDrawerById(item);
      return;
    }
    const newsIdx = target.closest<HTMLElement>('[data-news-idx]');
    if (newsIdx) { renderNewsDrawer(Number(newsIdx.dataset.newsIdx)); return; }
    const news = target.closest<HTMLElement>('[data-v5-news]');
    if (news) { renderNewsDrawer(Number(news.dataset.v5News)); return; }
    const detail = target.closest<HTMLElement>('[data-nx-detail]');
    if (!detail?.dataset.nxDetail) return;
    // 卡片内部按钮（收藏/复制/灯箱/链接）先处理，不触发整卡详情。
    const interactive = target.closest('a,button,[data-nx-save],[data-nx-copy],[data-nx-lightbox]');
    if (interactive && interactive !== detail) return;
    renderProjectDrawer(detail.dataset.nxDetail);
    if (target.closest('[data-install]')) requestAnimationFrame(()=>document.querySelector('[data-install-target]')?.scrollIntoView({block:'center'}));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target as HTMLElement;
    if (!target.matches('[data-nx-detail][tabindex]')) return;
    event.preventDefault();
    const slug = target.dataset.nxDetail;
    if (slug) renderProjectDrawer(slug);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { initAccountMenu(); initDetailTriggers(); });
} else {
  initAccountMenu();
  initDetailTriggers();
}
