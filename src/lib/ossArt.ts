/**
 * 项目配图解析：本地/人工图集 → art → GitHub 仓库预览图 → 终端兜底描述。
 * 本模块只解析来源，不生成假截图；外链失败由视图 onerror 切兜底封面。
 */
export interface ResolvedArt {
  src: string;
  isExternal: boolean;
  caption: string;
  fallbackTitle: string;
  fallbackRepo: string;
  fallbackLanguage: string;
}

interface ArtProject {
  name: string;
  repo: string;
  art?: string;
  gallery?: string[];
  snapshot: { language: string };
}

const safeSrc = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const src = value.trim();
  return src.startsWith('/') || /^https?:\/\//i.test(src) ? src : '';
};

const githubPreview = (repo: string): string => {
  const parts = String(repo || '').split('/').filter(Boolean).slice(0, 2);
  return parts.length === 2 ? `https://opengraph.githubassets.com/1/${parts.join('/')}` : '';
};

function resolved(project: ArtProject, src: string, caption: string): ResolvedArt {
  return {
    src,
    isExternal: /^https?:\/\//i.test(src),
    caption,
    fallbackTitle: project.name,
    fallbackRepo: project.repo,
    fallbackLanguage: project.snapshot.language,
  };
}

/** 图集按来源顺序返回；没有真实图片时返回空数组，由视图渲染数据卡兜底。 */
export function resolveProjectGallery(project: ArtProject): ResolvedArt[] {
  const curated = Array.isArray(project.gallery) ? project.gallery.map((src) => safeSrc(src)).filter(Boolean) : [];
  if (curated.length) return curated.map((src) => resolved(project, src, '项目截图'));
  const art = safeSrc(project.art);
  if (art) return [resolved(project, art, '项目截图')];
  const preview = githubPreview(project.repo);
  if (preview) return [resolved(project, preview, 'GitHub 仓库预览图')];
  return [];
}

/** 主图与图集首图一致，供缩略位置复用。 */
export function resolveProjectArt(project: ArtProject): ResolvedArt {
  return resolveProjectGallery(project)[0] || resolved(project, '', '');
}
