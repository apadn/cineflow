import fs from 'node:fs';
import path from 'node:path';
import { xmlEscape } from '../lib/util.js';

function tag(name, value) {
  if (value === undefined || value === null || value === '') return '';
  return `  <${name}>${xmlEscape(value)}</${name}>\n`;
}

function uniqueIds(details) {
  let out = '';
  if (details.tmdbId) out += `  <uniqueid type="tmdb" default="true">${details.tmdbId}</uniqueid>\n`;
  if (details.imdbId) out += `  <uniqueid type="imdb">${xmlEscape(details.imdbId)}</uniqueid>\n`;
  if (details.tvdbId) out += `  <uniqueid type="tvdb">${details.tvdbId}</uniqueid>\n`;
  return out;
}

function ratings(details) {
  if (!details.rating) return '';
  return `  <rating>${Number(details.rating).toFixed(1)}</rating>
  <votes>${details.votes || 0}</votes>
  <ratings>
    <rating name="tmdb" max="10" default="true">
      <value>${Number(details.rating).toFixed(1)}</value>
      <votes>${details.votes || 0}</votes>
    </rating>
  </ratings>
`;
}

function actors(details) {
  return (details.cast || [])
    .map(
      (a) =>
        `  <actor>\n    <name>${xmlEscape(a.name)}</name>\n    <role>${xmlEscape(a.role || '')}</role>\n    <order>0</order>\n  </actor>\n`
    )
    .join('');
}

function streamDetails(specs = {}) {
  const video = [
    specs.resolution ? `      <aspect>${xmlEscape(specs.resolution)}</aspect>` : '',
    specs.videoCodec ? `      <codec>${xmlEscape(specs.videoCodec)}</codec>` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const audio = [
    specs.audioCodec ? `      <codec>${xmlEscape(specs.audioCodec)}</codec>` : '',
    specs.audioChannels ? `      <channels>${xmlEscape(specs.audioChannels)}</channels>` : '',
  ]
    .filter(Boolean)
    .join('\n');
  if (!video && !audio) return '';
  return `<fileinfo>
  <streamdetails>
    ${video ? `<video>\n${video}\n    </video>` : ''}
    ${audio ? `<audio>\n${audio}\n    </audio>` : ''}
  </streamdetails>
</fileinfo>
`;
}

export function buildMovieNfo(details, specs = {}) {
  const lines = [`<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>`, `<movie>`];
  const body = [
    tag('title', details.title),
    tag('originaltitle', details.originalTitle),
    tag('sorttitle', details.title),
    tag('year', details.year),
    tag('premiered', details.releaseDate),
    tag('plot', details.overview),
    tag('outline', details.overview?.slice(0, 200)),
    tag('tagline', details.tagline),
    tag('runtime', details.runtime),
    tag('mpaa', details.certification),
    details.genres?.length ? details.genres.map((g) => tag('genre', g)).join('') : '',
    tag('studio', details.studios?.[0]),
    tag('country', details.countries?.[0]),
    ratings(details),
    uniqueIds(details),
    details.collection ? `  <set>\n    <name>${xmlEscape(details.collection)}</name>\n  </set>\n` : '',
    details.directors?.length ? tag('director', details.directors.join(' / ')) : '',
    actors(details),
    `  <thumb aspect="poster">poster.jpg</thumb>\n`,
    `  <fanart>\n    <thumb>fanart.jpg</thumb>\n  </fanart>\n`,
    tag('dateadded', new Date().toISOString().slice(0, 19).replace('T', ' ')),
  ].join('');
  return `${lines.join('\n')}\n${body}  ${streamDetails(specs).trim().replace(/\n/g, '\n  ')}\n</movie>\n`;
}

export function buildEpisodeNfo(details, episode, specs = {}) {
  const lines = [`<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>`, `<episodedetails>`];
  const body = [
    tag('title', episode.title || `第 ${episode.episode} 集`),
    tag('showtitle', details.title),
    tag('season', episode.season),
    tag('episode', episode.episode),
    tag('year', details.year),
    tag('premiered', episode.airDate),
    tag('plot', episode.overview || details.overview),
    tag('runtime', episode.runtime),
    ratings({ rating: episode.rating || details.rating, votes: details.votes }),
    uniqueIds(details),
    `  <thumb>${xmlEscape(`${path.basename(episode.baseName || 'thumb')}-thumb.jpg`)}</thumb>\n`,
    details.directors?.length ? tag('director', details.directors.join(' / ')) : '',
    actors(details),
    tag('dateadded', new Date().toISOString().slice(0, 19).replace('T', ' ')),
  ].join('');
  return `${lines.join('\n')}\n${body}  ${streamDetails(specs).trim().replace(/\n/g, '\n  ')}\n</episodedetails>\n`;
}

export function buildTvShowNfo(details) {
  const body = [
    tag('title', details.title),
    tag('originaltitle', details.originalTitle),
    tag('year', details.year),
    tag('premiered', details.releaseDate),
    tag('plot', details.overview),
    tag('tagline', details.tagline),
    tag('runtime', details.runtime),
    tag('mpaa', details.certification),
    details.genres?.length ? details.genres.map((g) => tag('genre', g)).join('') : '',
    tag('studio', details.networks?.[0] || details.studios?.[0]),
    ratings(details),
    uniqueIds(details),
    details.directors?.length ? tag('director', details.directors.join(' / ')) : '',
    actors(details),
    `  <thumb aspect="poster">poster.jpg</thumb>\n`,
    `  <fanart>\n    <thumb>fanart.jpg</thumb>\n  </fanart>\n`,
    tag('season', '-1'),
    tag('episode', '-1'),
    tag('status', details.status),
    tag('dateadded', new Date().toISOString().slice(0, 19).replace('T', ' ')),
  ].join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n<tvshow>\n${body}</tvshow>\n`;
}

export function writeNfo(filePath, xml) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, xml, 'utf8');
  return filePath;
}
