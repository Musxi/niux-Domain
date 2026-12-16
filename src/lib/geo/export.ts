import { strToU8, zipSync } from 'fflate';
import type { GeneratedGeoAssetBundle, GeoAssetKey } from './assets';

export function exportGeoZip(bundle: GeneratedGeoAssetBundle, selection: readonly GeoAssetKey[], isZh: boolean) {
  const files: Record<string, Uint8Array> = {};
  const instructions: string[] = [];
  if (selection.includes('llms')) {
    files['llms.txt'] = strToU8(bundle.llmsTxt);
    files['llms-full.txt'] = strToU8(bundle.llmsFullTxt);
  }
  if (selection.includes('robots')) files['robots.txt'] = strToU8(bundle.robotsTxt);
  if (selection.includes('sitemap')) files['sitemap.xml'] = strToU8(bundle.sitemapXml);
  const rootFiles = Object.keys(files).join(', ');
  if (rootFiles) {
    instructions.push(isZh
      ? `核对并备份原文件后，将以下文件放到网站根目录：${rootFiles}。`
      : `Review and back up existing files, then upload these files to the site root: ${rootFiles}.`);
  }
  if (selection.includes('schema')) {
    files['schema-json-ld.json'] = strToU8(bundle.schemaJsonLd);
    instructions.push(isZh
      ? '核对结构化数据与页面内容是否一致。将 schema-json-ld.json 的内容放入对应页面 <head> 内的 <script type="application/ld+json">…</script>，替换已有的同类标记。仅上传 JSON 文件不会生效。'
      : 'Check the markup against visible content. Embed the contents of schema-json-ld.json in <script type="application/ld+json">…</script> inside the page <head>, replacing equivalent markup. Uploading the JSON file alone has no effect.');
  }
  files['README.txt'] = strToU8(instructions.join('\n\n'));
  return zipSync(files);
}
