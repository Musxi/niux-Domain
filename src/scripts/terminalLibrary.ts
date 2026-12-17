/** v5 项目库交互：变更环境/类型/排序/视图后由 SSR 重新渲染，避免客户端维护第二套数据。 */
import { navigateWithPreviewSession } from './ui';

function initLibrary(): void {
  if (!document.querySelector('[data-v5-projects]')) return;
  const navigate = (mutate: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(window.location.search);
    mutate(params);
    const query = params.toString();
    void navigateWithPreviewSession(`${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`, {
      replace: true, forceReload: true, skipDirtyCheck: true, keepScroll: true,
    });
  };
  const set = (params: URLSearchParams, key: string, value: string, defaultValue = '') => {
    if (value && value !== defaultValue) params.set(key, value); else params.delete(key);
  };

  const type = document.getElementById('v5LibType') as HTMLSelectElement | null;
  type?.addEventListener('change', () => navigate((params) => set(params, 'lib_type', type.value)));
  const sort = document.getElementById('v5LibSort') as HTMLSelectElement | null;
  sort?.addEventListener('change', () => navigate((params) => set(params, 'lib_sort', sort.value, 'commits')));

  document.querySelectorAll<HTMLElement>('[data-v5-lib-env]').forEach((chip) => {
    chip.addEventListener('click', () => navigate((params) => set(params, 'lib_env', chip.dataset.v5LibEnv || '')));
  });
  document.querySelectorAll<HTMLElement>('[data-v5-view]').forEach((button) => {
    button.addEventListener('click', () => navigate((params) => set(params, 'lib_layout', button.dataset.v5View || 'blocks', 'blocks')));
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initLibrary);
else initLibrary();
