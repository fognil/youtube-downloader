const { spawn, execSync } = require('child_process');
const path = require('path');

const DOWNLOADS_DIR = path.join(__dirname, '../../downloads');

// Allowlist of valid YouTube-like hostnames
const ALLOWED_HOSTS = [
  'youtube.com', 'www.youtube.com', 'm.youtube.com',
  'youtu.be', 'music.youtube.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com',
];

function sanitizeUrl(url) {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Only HTTP/HTTPS URLs are allowed');
    }
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_HOSTS.some((h) => host === h || host.endsWith('.' + h))) {
      throw new Error('Only YouTube URLs are supported');
    }
    return parsed.toString();
  } catch (err) {
    if (err.message.includes('YouTube') || err.message.includes('HTTP')) throw err;
    throw new Error('Invalid URL format');
  }
}

function runYtdlp(args, { cookieFile } = {}) {
  if (cookieFile) args.unshift('--cookies', cookieFile);
  return new Promise((resolve, reject) => {
    const proc = spawn('yt-dlp', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => (stdout += d));
    proc.stderr.on('data', (d) => (stderr += d));
    proc.on('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || `yt-dlp exited with code ${code}`));
    });
    proc.on('error', (err) => {
      if (err.code === 'ENOENT') reject(new Error('yt-dlp not found. Install with: brew install yt-dlp'));
      else reject(err);
    });
  });
}

async function getVideoInfo(url, opts = {}) {
  const raw = await runYtdlp([
    '--dump-json',
    '--no-warnings',
    '--no-playlist',
    url,
  ], opts);
  const info = JSON.parse(raw);
  return normalizeVideoInfo(info);
}

async function getPlaylistInfo(url, opts = {}) {
  const raw = await runYtdlp([
    '--flat-playlist',
    '--dump-json',
    '--no-warnings',
    url,
  ], opts);

  const lines = raw.split('\n').filter(Boolean);
  const entries = lines.map((line) => JSON.parse(line));

  const first = entries[0];
  const isPlaylist = entries.length > 1 || first._type === 'playlist';

  if (!isPlaylist) {
    return { type: 'video', video: normalizeVideoInfo(first) };
  }

  return {
    type: 'playlist',
    playlist: {
      title: first.playlist_title || first.title || 'Playlist',
      count: entries.length,
      entries: entries.map((e) => ({
        id: e.id || e.url,
        url: e.url ? (e.url.startsWith('http') ? e.url : `https://www.youtube.com/watch?v=${e.id}`) : `https://www.youtube.com/watch?v=${e.id}`,
        title: e.title || e.id || 'Unknown',
        duration: e.duration || 0,
        thumbnail: e.thumbnails?.[0]?.url || e.thumbnail || null,
      })),
    },
  };
}

async function getInfo(url, opts = {}) {
  const safeUrl = sanitizeUrl(url);

  if (safeUrl.includes('playlist?list=') || safeUrl.includes('&list=')) {
    try {
      return await getPlaylistInfo(safeUrl, opts);
    } catch {
      // Fall through to single video
    }
  }

  // Channel URLs: /@channel, /c/channel, /channel/
  if (safeUrl.match(/youtube\.com\/(@[\w.-]+|c\/[\w.-]+|channel\/[\w.-]+)/)) {
    try {
      return await getPlaylistInfo(safeUrl, opts);
    } catch {
      // Fall through
    }
  }

  try {
    const video = await getVideoInfo(safeUrl, opts);
    return { type: 'video', video };
  } catch (err) {
    try {
      return await getPlaylistInfo(safeUrl, opts);
    } catch {
      throw err;
    }
  }
}

function normalizeVideoInfo(info) {
  const formats = [];
  const seen = new Set();

  if (info.formats) {
    for (const f of info.formats) {
      if (f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none') {
        const key = `${f.height}p`;
        if (f.height && !seen.has(key)) {
          seen.add(key);
          formats.push({
            formatId: f.format_id,
            label: `${f.height}p`,
            height: f.height,
            ext: f.ext,
            filesize: f.filesize || f.filesize_approx || 0,
            type: 'video',
          });
        }
      }
    }
  }

  formats.sort((a, b) => b.height - a.height);
  formats.unshift({ formatId: 'bestvideo+bestaudio/best', label: 'Best Quality', height: 9999, ext: 'mp4', type: 'video' });
  formats.push({ formatId: 'bestaudio[ext=m4a]/bestaudio', label: 'Audio (M4A)', ext: 'm4a', type: 'audio' });
  formats.push({ formatId: 'bestaudio', label: 'Audio (MP3)', ext: 'mp3', type: 'audio' });

  const subtitles = [];
  if (info.subtitles) {
    for (const lang of Object.keys(info.subtitles)) {
      subtitles.push(lang);
    }
  }
  if (info.automatic_captions) {
    for (const lang of Object.keys(info.automatic_captions)) {
      if (!subtitles.includes(lang)) subtitles.push(`${lang} (auto)`);
    }
  }

  return {
    id: info.id,
    url: info.webpage_url || info.url,
    title: info.title,
    duration: info.duration || 0,
    thumbnail: info.thumbnail || info.thumbnails?.[info.thumbnails.length - 1]?.url || null,
    channel: info.uploader || info.channel || '',
    formats,
    subtitles,
  };
}

/**
 * Start a download with all supported options
 */
function startDownload(url, opts, onProgress) {
  const { formatId, outputPath, subtitleLangs, sponsorBlock, rateLimit, cookieFile, writeThumbnail, filenameTemplate } = opts;
  const isAudioMp3 = formatId === 'bestaudio' && !formatId.includes('m4a');
  const args = [
    '-f', formatId,
    '--no-warnings',
    '--no-playlist',
    '--progress-template', '%(progress._percent_str)s %(progress._speed_str)s %(progress._eta_str)s',
    '-o', outputPath,
  ];

  if (isAudioMp3) {
    args.push('-x', '--audio-format', 'mp3');
  } else if (formatId.includes('bestvideo')) {
    args.push('--merge-output-format', 'mp4');
  }

  if (subtitleLangs && subtitleLangs.length > 0) {
    args.push('--write-subs', '--sub-langs', subtitleLangs.join(','), '--sub-format', 'srt/vtt/best');
    // --no-embed-subs: keep subtitle as separate .srt/.vtt files for download
    // Users get both the video and the subtitle file separately
  }

  if (sponsorBlock) {
    args.push('--sponsorblock-remove', 'default');
  }

  if (rateLimit) {
    args.push('--rate-limit', rateLimit);
  }

  if (cookieFile) {
    args.push('--cookies', cookieFile);
  }

  if (writeThumbnail) {
    args.push('--write-thumbnail', '--convert-thumbnails', 'jpg');
  }

  args.push(url);

  const proc = spawn('yt-dlp', args);
  let lastProgress = 0;

  const parseProgress = (data) => {
    const line = data.toString().trim();
    const match = line.match(/([\d.]+)%\s+(\S+)\s+(\S+)/);
    if (match) {
      const percent = parseFloat(match[1]);
      if (percent > lastProgress) {
        lastProgress = percent;
        onProgress({ percent, speed: match[2], eta: match[3] });
      }
    }
  };

  proc.stdout.on('data', parseProgress);
  proc.stderr.on('data', parseProgress);

  return proc;
}

/**
 * Get yt-dlp version info and check for updates
 */
function getVersion() {
  try {
    const version = execSync('yt-dlp --version', { encoding: 'utf8' }).trim();
    return version;
  } catch {
    return null;
  }
}

function updateYtdlp() {
  return new Promise((resolve, reject) => {
    const proc = spawn('yt-dlp', ['-U'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    proc.stdout.on('data', (d) => (output += d));
    proc.stderr.on('data', (d) => (output += d));
    proc.on('close', (code) => {
      if (code === 0) resolve(output.trim());
      else reject(new Error(output.trim() || 'Update failed'));
    });
    proc.on('error', reject);
  });
}

module.exports = { getInfo, getVideoInfo, startDownload, sanitizeUrl, getVersion, updateYtdlp, DOWNLOADS_DIR };
