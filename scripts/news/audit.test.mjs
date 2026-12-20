import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectEdition, coverage, matchingEditions } from './audit.mjs';

const now = Date.parse('2026-12-19T18:00:00Z');
const news = ['a','b','c'].map(id => ({id,locale:'zh',kind:'feed',source_kind:'d1',url:'https://github.com/org/' + id,
  source:'GitHub',title:'开源项目 ' + id,brief:'简讯',isoDate:'2026-12-20',relatedSlug:'test'}));
const data = {ok:true,lang:'zh',projectsSource:'d1',newsSource:'d1',news,
  projects:[{slug:'test',source:'d1',snapshotDate:'2026-12-19'}]};
const html = '<div id="v5FeedList"><article class="feedItem"><button data-news-id="a"></button></article></div>';
const errors = (overrides, page = html) => inspectEdition('zh',{...data,...overrides},page,now).failures;

test('content audit rejects empty SSR, broken associations, stale Feed, unexpected languages and stale snapshots', () => {
  assert.deepEqual(errors({}),[]);
  assert.ok(errors({},'').some(x => x.includes('default')));
  assert.ok(errors({news:[]}).includes('fewer than 3 stories'));
  assert.ok(errors({news:news.map(n => ({...n,kind:'release'}))}).includes('no recent Feed stories'));
  assert.ok(errors({news:news.map(n => ({...n,isoDate:'2026-12-16'}))}).includes('no recent Feed stories'));
  assert.ok(errors({news:news.map(n => ({...n,relatedSlug:'unknown'}))}).includes('missing linked project'));
  assert.ok(errors({news:news.map(n => ({...n,title:'Title',brief:'中文摘要'}))}).includes('language mismatch'));
  assert.ok(errors({projects:[{...data.projects[0],snapshotDate:'2026-12-15'}]}).includes('stale project snapshots'));
});

test('bilingual coverage requires matching origins and project links, not just equal counts', () => {
  const translated = news.map(n => ({...n,translatedFrom:'zh',locale:'en',title:'Open source story'}));
  assert.deepEqual(coverage(news,translated),{total:3,paired:3,ok:true});
  assert.equal(coverage(news,translated.slice(0,2)).ok,false);
  assert.equal(coverage(news,translated.map(n => ({...n,url:'https://example.org'}))).ok,false);
  assert.equal(coverage(news,translated.map(n => ({...n,relatedSlug:'other'}))).ok,false);
  assert.equal(coverage(news,translated.map(n => ({...n,locale:'zh'}))).ok,false);
  assert.equal(matchingEditions(translated[0],news[0]),true);
  assert.equal(matchingEditions(translated[0],news[1]),false);
  const release = {...news[0],kind:'release'};
  assert.equal(matchingEditions(release,{...release,locale:'en'}),true);
  assert.equal(matchingEditions(release,translated[0]),false);
});
