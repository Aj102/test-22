/* =====================================================
   CFSI Student Portfolio - Bilingual Safety & Anti-Troll Engine
   Scans text, URLs, names, comments, and files BEFORE submission:
   - Local bilingual filter (English, Filipino / Tagalog / Bisaya / Taglish):
     * Profanity, vulgarities, slurs, bullying, threats, NSFW/adult content
     * Unsafe, prank, IP-logger, and adult URLs
     * Trolls, jokes, Pinoy & English memes/brainrot, casual photo banter,
       and keyboard-smash / gibberish on academic uploads
   - Remote moderation via Supabase Edge Function "moderate-upload"
     for images, video frames, PDFs, DOCX, and text documents.
   - Web originality check via Supabase Edge Function "check-plagiarism"
     for project titles, descriptions, reflections, and readable documents.
   ===================================================== */

// Build stamp: if this line is missing from the browser Console, the page is
// still running an older copy of this file and the new checks cannot run.
console.info('%c[safety.js] Loaded build 2026-12-16 - upload safety v15 (block same-picture copies found by the web check)', 'color:#0a7;font-weight:bold');

const SAFETY_FUNCTION = 'moderate-upload';
const PLAGIARISM_FUNCTION = 'check-plagiarism';
// Short entries cannot be compared meaningfully, but a project file copied from
// the web can still be caught from a short description plus the document text.
const PLAGIARISM_MIN_CHARS = 150;
const PLAGIARISM_MAX_CHARS = 6000;
// Client-side cache of recent originality results so repeated submissions of
// the same text do not burn free search credits. Cleared on page reload.
const PLAGIARISM_CACHE = new Map();
const PLAGIARISM_CACHE_MAX = 20;
// Cache entries: { result, expiresAt }. Successful results persist for the session;
// unavailable results expire after 2 minutes so a quota reset can be retried.
function cachePlagiarismResult(key, result) {
    if (!result) return;
    const ttl = result.checked ? 0 : 2 * 60 * 1000;
    PLAGIARISM_CACHE.set(key, { result, expiresAt: ttl ? Date.now() + ttl : 0 });
    // Evict oldest entries if the cache grows too large.
    if (PLAGIARISM_CACHE.size > PLAGIARISM_CACHE_MAX) {
        const firstKey = PLAGIARISM_CACHE.keys().next().value;
        PLAGIARISM_CACHE.delete(firstKey);
    }
}

// Patch the cache-read check to honor TTL.
function getCachedPlagiarismResult(key) {
    const entry = PLAGIARISM_CACHE.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
        PLAGIARISM_CACHE.delete(key);
        return null;
    }
    return entry.result;
}
const SAFETY_MAX_IMAGES = 3;
const SAFETY_MAX_VIDEO_FRAMES = 4;
const SAFETY_MAX_TEXT = 6000;
const SAFETY_IMAGE_MAX_SIDE = 1024;
const SAFETY_VIDEO_MAX_SIDE = 720;

let __safetyPdfPromise = null;
let __safetyZipPromise = null;
let __safetyModal = null;
let __academicModal = null;
let __integrityModal = null;

/* ---------- lazy third-party loaders (only when needed) ---------- */
function loadExternalScript(src) {
    return new Promise((resolve, reject) => {
        const existing = document.querySelector(`script[src="${src}"]`);
        if (existing) {
            if (existing.dataset.loaded === '1') return resolve();
            existing.addEventListener('load', () => resolve());
            existing.addEventListener('error', () => reject(new Error('Failed to load ' + src)));
            return;
        }

        const script = document.createElement('script');
        script.src = src;
        script.onload = () => { script.dataset.loaded = '1'; resolve(); };
        script.onerror = () => reject(new Error('Failed to load ' + src));
        document.head.appendChild(script);
    });
}

async function loadPdfJs() {
    if (!__safetyPdfPromise) {
        __safetyPdfPromise = (async () => {
            await loadExternalScript('https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js');
            if (!window.pdfjsLib) throw new Error('pdf.js did not load');
            window.pdfjsLib.GlobalWorkerOptions.workerSrc =
                'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
            return window.pdfjsLib;
        })().catch(err => {
            __safetyPdfPromise = null;
            throw err;
        });
    }
    return __safetyPdfPromise;
}

async function loadJSZip() {
    if (!__safetyZipPromise) {
        __safetyZipPromise = (async () => {
            await loadExternalScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
            if (!window.JSZip) throw new Error('JSZip did not load');
            return window.JSZip;
        })().catch(err => {
            __safetyZipPromise = null;
            throw err;
        });
    }
    return __safetyZipPromise;
}

/* ---------- image helpers ---------- */
function loadImageElement(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image could not be read'));
        img.src = url;
    });
}

async function imageToDataUrl(source, maxWidth = SAFETY_IMAGE_MAX_SIDE) {
    const objectUrl = typeof source === 'string' ? source : URL.createObjectURL(source);
    try {
        const img = await loadImageElement(objectUrl);
        const scale = Math.min(1, maxWidth / (img.naturalWidth || img.width || maxWidth));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.72);
    } finally {
        if (typeof source !== 'string') URL.revokeObjectURL(objectUrl);
    }
}

/* ---------- video frame sampling ---------- */
function captureVideoFrame(video, time, maxWidth = 960) {
    return new Promise((resolve, reject) => {
        const onSeeked = () => {
            cleanup();
            try {
                const scale = Math.min(1, maxWidth / (video.videoWidth || maxWidth));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round((video.videoWidth || maxWidth) * scale));
                canvas.height = Math.max(1, Math.round((video.videoHeight || maxWidth) * scale));
                canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.7));
            } catch (err) {
                reject(err);
            }
        };
        const timer = setTimeout(() => { cleanup(); reject(new Error('Video frame timeout')); }, 6000);
        function cleanup() {
            clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
        }
        video.addEventListener('seeked', onSeeked);
        video.currentTime = Math.min(time, Math.max(0, (video.duration || 1) - 0.1));
    });
}

async function extractVideoFrames(file, maxFrames = SAFETY_MAX_VIDEO_FRAMES) {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.playsInline = true;

    const objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;

    try {
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Video load timeout')), 8000);
            video.onloadeddata = () => { clearTimeout(timer); resolve(); };
            video.onerror = () => { clearTimeout(timer); reject(new Error('Video could not be read')); };
        });

        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        const fractions = maxFrames >= 4
            ? [0.06, 0.32, 0.62, 0.9]
            : maxFrames === 3
                ? [0.06, 0.5, 0.9]
                : maxFrames === 2
                    ? [0.15, 0.8]
                    : [0.5];
        const times = fractions.slice(0, Math.max(1, maxFrames)).map(fraction => {
            const t = duration ? duration * fraction : 0;
            return Math.min(t, Math.max(0, (duration || 1) - 0.1));
        });

        const frames = [];
        for (const time of times) {
            try {
                frames.push(await captureVideoFrame(video, time, SAFETY_VIDEO_MAX_SIDE));
            } catch {
                /* skip this frame */
            }
        }
        return { duration, frames };
    } finally {
        video.removeAttribute('src');
        URL.revokeObjectURL(objectUrl);
    }
}

/* ---------- document text extraction ---------- */
const SAFETY_TEXT_EXTENSIONS = /\.(txt|csv|md|json|html?|css|js|jsx|ts|tsx|py|xml|svg|log|sql|ini|yml|yaml)$/i;

async function extractPdfText(file) {
    const pdfjs = await loadPdfJs();
    const data = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data, disableAutoFetch: true, isEvalSupported: false }).promise;

    const pages = [];
    const pageCount = Math.min(doc.numPages, 5);
    for (let p = 1; p <= pageCount; p++) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        pages.push(content.items.map(item => item.str || '').join(' '));
        if (pages.join(' ').length > 6000) break;
    }
    return pages.join('\n').slice(0, 6000);
}

async function extractDocxText(file) {
    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(file);
    const entry = zip.file('word/document.xml');
    if (!entry) return '';
    const xml = await entry.async('string');
    const parsed = new DOMParser().parseFromString(xml, 'application/xml');
    return (parsed.documentElement.textContent || '').replace(/\s+/g, ' ').slice(0, 6000);
}

/* ---------- payload builder ---------- */
async function buildSafetyPayload(files, metaText) {
    const texts = [];
    const images = [];
    const videos = [];
    const meta = String(metaText || '').trim();
    if (meta) texts.push(meta);

    const allFiles = Array.from(files || []);
    if (allFiles.length) {
        texts.push(allFiles.map(f => `File: ${f.name}`).join('\n'));
    }

    for (const file of allFiles) {
        const type = file.type || '';

        try {
            if (images.length < SAFETY_MAX_IMAGES && type.startsWith('image/')) {
                images.push(await imageToDataUrl(file));
                continue;
            }

            if (type.startsWith('video/')) {
                const sample = await extractVideoFrames(file, SAFETY_MAX_VIDEO_FRAMES);
                if (sample.frames.length) {
                    videos.push({
                        name: file.name,
                        duration: Math.round(sample.duration || 0),
                        frames: sample.frames
                    });
                } else {
                    texts.push(`Note: ${file.name} is a video but no frames could be extracted for review.`);
                }
                continue;
            }

            if (/pdf$/i.test(type) || /\.pdf$/i.test(file.name)) {
                texts.push(await extractPdfText(file));
                continue;
            }

            if (/wordprocessingml/i.test(type) || /\.docx$/i.test(file.name)) {
                texts.push(await extractDocxText(file));
                continue;
            }

            if (SAFETY_TEXT_EXTENSIONS.test(file.name) || type.startsWith('text/')) {
                const raw = await file.slice(0, 20000).text();
                texts.push(raw.slice(0, 2500));
                continue;
            }
        } catch (err) {
            console.warn(`Safety AI could not inspect ${file.name}:`, err.message || err);
        }
    }

    return {
        text: texts.filter(Boolean).join('\n').slice(0, SAFETY_MAX_TEXT),
        images,
        videos
    };
}

/* =====================================================
   BILINGUAL TEXT NORMALIZATION & SAFETY RULES
   ===================================================== */

const SAFETY_LEET_MAP = {
    '0': 'o',
    '1': 'i',
    '!': 'i',
    '3': 'e',
    '4': 'a',
    '@': 'a',
    '$': 's',
    '5': 's',
    '7': 't',
    '8': 'b'
};

function stripZeroWidthAndDiacritics(raw) {
    return String(raw || '')
        .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '');
}

function collapseSpacedLetters(text) {
    // Joins obfuscated single letters like "g a g o", "p.u.t.a", "b-o-b-o"
    return text.replace(/(?:^|(?<=\s))([a-z0-9@$!])(?:[\s._*-]+([a-z0-9@$!])){2,}(?=\s|$)/gi, match =>
        match.replace(/[\s._*-]+/g, '')
    );
}

function deobfuscateMixedTokens(text) {
    // Only converts leetspeak inside tokens that contain letters/symbols like g@g0 or b0b0,
    // leaving pure numbers like "Grade 11" or "2026" untouched.
    return text.replace(/[^\s]+/g, token => {
        if (!/[a-z@$!]/i.test(token)) return token;
        return token.replace(/[01!34@$578]/g, ch => SAFETY_LEET_MAP[ch] || ch);
    });
}

function buildSafetyVariants(rawText) {
    const cleaned = stripZeroWidthAndDiacritics(rawText).toLowerCase();
    const spacedCollapsed = collapseSpacedLetters(cleaned);
    const plain = spacedCollapsed
        .replace(/[_*`~|]+/g, ' ')
        .replace(/[-/\\.,;:!?()"'[\]{}]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const deleet = deobfuscateMixedTokens(spacedCollapsed)
        .replace(/[_*`~|]+/g, ' ')
        .replace(/[-/\\.,;:!?()"'[\]{}]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    // Collapse repeated letters (3+ -> 1, and 2+ -> 1 for stretched obfuscation like "gagooo" or "bboobboo")
    const squeezed = deleet.replace(/([a-z])\1+/g, '$1');

    return Array.from(new Set([plain, deleet, squeezed].filter(Boolean)));
}

function wordBoundaryRegex(body) {
    return new RegExp(`(?:^|[^a-z0-9])(?:${body})(?=[^a-z0-9]|$)`, 'i');
}

/* ---------- Tier A: Hard Safety Patterns (Profanity, Slurs, NSFW, Threats) ---------- */
const SAFETY_EN_PROFANITY_RE = wordBoundaryRegex([
    'fuck(?:ing|ed|er|ers|s|tard)?',
    'motherfuck(?:er|ers|ing)?',
    'mofo',
    'shit(?:ty|ting|head|post|posts|posting|s)?',
    'bullshit',
    'bitch(?:es|ing|y)?',
    'asshole(?:s)?',
    'dick(?:head|s)?',
    'cock(?:sucker|s)?',
    'pussy',
    'cunt(?:s)?',
    'whore(?:s)?',
    'slut(?:s|ty)?',
    'bastard(?:s)?',
    'douche(?:bag)?',
    'jackass',
    'wanker',
    'stfu',
    'gtfo',
    'kys',
    'crap(?:py|s)?',
    'piss(?:ed|ing|es|off)?',
    'prick(?:s)?',
    'dumbass(?:es)?',
    'dipshit',
    'twat(?:s)?',
    'tosser',
    'arse(?:hole)?',
    'bugger(?:s)?',
    'damn(?:ed|it)?',
    'screw\\s+you',
    'suck\\s+my',
    'go\\s+to\\s+hell',
    'son\\s+of\\s+a\\s+bitch',
    'shut\\s+your\\s+mouth',
    'shut\\s+up'
].join('|'));

const SAFETY_EN_NSFW_RE = wordBoundaryRegex([
    'porn(?:o|ography|hub)?',
    'hentai',
    'rule34',
    'e621',
    'nhentai',
    'hanime',
    'onlyfans',
    'fansly',
    'nsfw',
    'xxx',
    'nude(?:s)?',
    'naked',
    'boob(?:s|ies)?',
    'tits',
    'titties',
    'milf',
    'thot(?:s)?',
    'dildo',
    'blowjob',
    'handjob',
    'cumshot',
    'masturbat(?:e|ion|ing)?',
    'horny',
    'fap(?:ping)?',
    'jerk\\s+off',
    'erotic(?:a)?',
    'stripchat',
    'chaturbate',
    'brazzers',
    'xvideos',
    'xnxx',
    'xhamster',
    'redtube',
    'youporn'
].join('|'));

const SAFETY_EN_SLURS_HATE_RE = wordBoundaryRegex([
    'nigg(?:er|ers|a|as|ah)',
    'fagg?(?:ot|ots|s)?',
    'retard(?:ed|s)?',
    'chink(?:s)?',
    'kike(?:s)?',
    'spic(?:s)?',
    'tranny',
    'wetback'
].join('|'));

const SAFETY_FILIPINO_PROFANITY_RE = wordBoundaryRegex([
    'puta(?:ng\\s*ina(?:\\s*(?:mo|nyo|niyo|ninyo|ka))?|ngina(?:mo|nyo|niyo)?|ng\\s*inang|mo|ka)?',
    'pota(?:ng\\s*ina|ngina|mo)?',
    'tang\\s*ina(?:\\s*(?:mo|nyo|niyo|ninyo|ka))?',
    'tangina(?:mo|nyo|niyo)?',
    'tngina(?:mo)?',
    'tangna',
    'king\\s*ina(?:mo)?',
    'kingina(?:mo)?',
    'amputa',
    'ampota',
    'ampotek',
    'deputa',
    'depota',
    'anak\\s+ng\\s+puta',
    'putragis',
    'pucha(?:ng)?',
    'punyeta',
    'punyemas',
    'pakshet',
    'pak\\s*yu',
    'pakyu',
    'fakyu',
    'gago(?:ng)?',
    'gagi',
    'kagaguhan',
    'ginagago',
    'tarantad[oa]',
    'kupal(?:oid)?',
    'ulol',
    'ulul',
    'buang',
    'boang',
    'abno',
    'abnormal\\s+ka',
    'bobo(?:ng)?',
    'bob[oa]',
    'kabobohan',
    'vovo',
    'bogo(?:a)?',
    'tanga(?:ng)?',
    'katangahan',
    'inutil',
    'ungas',
    'tont[oa]',
    'engot',
    'bopol',
    'shunga',
    'hinayupak',
    'lintik',
    'leche',
    'letse',
    'bwisit',
    'buwisit',
    'walang\\s*hiya',
    'walang\\s+kwenta',
    'walang\\s+silbi',
    'kapal\\s+ng\\s+mukha',
    'animal\\s+ka',
    'hayop\\s+ka',
    'yawa(?:a)?',
    'giatay',
    'atay\\s+ka',
    'pisting\\s*yawa',
    'piste',
    'pisti',
    'kayata',
    'kayat',
    'animala',
    'pakno',
    'shet',
    'syet',
    'shat',
    'buset',
    'bweset',
    'hudas',
    'siraulo',
    'sira\\s+ulo',
    'topak',
    'may\\s+topak',
    'abnoy',
    'bopols',
    'bogok',
    'bengag',
    'tangahan',
    'kagaguhan',
    'putaena',
    'potaena',
    'taena',
    'tangena',
    'putang\\s*inamo',
    'putanginamo',
    'lintik\\s+ka',
    'peste\\s+ka',
    'pisting\\s+yawa',
    'yawa',
    'giatay',
    'atay',
    'bogo',
    'buang',
    'boang',
    'pakyu\\s+ka',
    'pak\\s*yu\\s+ka'
].join('|'));

const SAFETY_FILIPINO_SLURS_HARASSMENT_RE = wordBoundaryRegex([
    'bisakol',
    'pang\\s*-?\\s*bisaya',
    'pangbisaya',
    'bisaya\\s+(?:joke|meme|memes|moment|moments|gaming|hits|vibes|moves|ka)',
    'mukhang\\s+bisaya',
    'ugaling\\s+bisaya',
    'tagalog\\s+vs\\s+bisaya',
    'skwater',
    'squammy',
    'squatter\\s+ka',
    'panget(?:\\s+(?:mo|ka|niyo))?',
    'pangit\\s+(?:mo|ka|niyo)',
    'chaka(?:\\s+(?:mo|ka))?',
    'maasim(?:\\s+(?:ka|mo))?',
    'baho\\s+(?:mo|ka)',
    'dugyot',
    'manyak(?:is)?',
    'bading\\s+ka',
    'bakla\\s+ka',
    'bayot\\s+ka',
    'supot'
].join('|'));

const SAFETY_FILIPINO_NSFW_RE = wordBoundaryRegex([
    'kantot(?:an)?',
    'iyot(?:an)?',
    'jakol',
    'jabol',
    'chupa(?:in)?',
    'tsupa',
    'titi',
    'tite',
    'etits',
    'puke',
    'puki',
    'pekpek',
    'bilat',
    'burat',
    'bayag',
    'tamod',
    'libog',
    'malibog',
    'bastusan',
    'bastos\\s+(?:ka|mo)',
    'pokpok',
    'bold\\s+(?:video|scandal|pinay)',
    'scandal\\s+video'
].join('|'));

const SAFETY_THREAT_SELF_HARM_RE = wordBoundaryRegex([
    'kill\\s+yourself',
    'hang\\s+yourself',
    'commit\\s+suicide',
    'shoot\\s+up\\s+(?:the\\s+)?school',
    'bomb\\s+threat',
    'i\\s+will\\s+kill\\s+you',
    'papatayin\\s+kita',
    'mamatay\\s+ka\\s+na',
    'magpakamatay\\s+ka',
    'barilin\\s+kita',
    'saksakin\\s+kita'
].join('|'));

/* ---------- Unsafe / Prank / Adult URL Detection ---------- */
const SAFETY_BLOCKED_URL_DOMAINS = [
    'pornhub.com', 'xvideos.com', 'xnxx.com', 'xhamster.com', 'redtube.com',
    'youporn.com', 'brazzers.com', 'onlyfans.com', 'fansly.com', 'rule34.xxx',
    'e621.net', 'nhentai.net', 'hanime.tv', 'chaturbate.com', 'stripchat.com',
    'grabify.link', 'iplogger.org', 'iplogger.com', '2no.co', 'yip.su',
    'blasze.com', 'meatspin.com', 'lemonparty.org', 'goatse.cx', '2girls1cup.ca'
];
const SAFETY_RICKROLL_IDS = /dQw4w9WgXcQ/i;

function inspectUrlSafety(rawUrl) {
    const value = String(rawUrl || '').trim();
    if (!value) return null;

    if (/^(?:javascript|data|vbscript):/i.test(value)) {
        return 'Links must use http:// or https:// (unsafe link schemes are blocked).';
    }

    let parsed;
    try {
        parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
        return null;
    }

    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (SAFETY_BLOCKED_URL_DOMAINS.some(d => host === d || host.endsWith('.' + d))) {
        return `The link domain "${host}" is blocked for adult, shock, or tracking content.`;
    }
    if (SAFETY_RICKROLL_IDS.test(value)) {
        return 'Prank links are not allowed in academic portfolios.';
    }
    return null;
}

function extractUrlsFromText(text) {
    const matches = String(text || '').match(/(?:https?:\/\/|javascript:|data:|vbscript:)[^\s"'<>]+/gi);
    return matches || [];
}

/* ---------- Tier B: Non-Academic, Troll, Meme & Brainrot Filters ---------- */
const SAFETY_MEME_NAME = /(^|[^a-z])(dank|shitpost|trollface|ragecomics?|skibidi|gyatt|brainrot|rickroll|bisakol|dogshow)([^a-z]|$)/i;

const SAFETY_TROLL_EN_RE = wordBoundaryRegex([
    'it\'?s\\s+a\\s+meme',
    'just\\s+a\\s+(?:meme|joke|prank|test)',
    'meme\\s+(?:lang|only)',
    'dank\\s+memes?',
    'shitpost(?:s|ing)?',
    'trollface',
    'just\\s+trolling',
    'trolling\\s+(?:lang|you|him|her|them|people)',
    'brain\\s*rot',
    'skibidi(?:\\s+toilet)?',
    'gyatt',
    'rizz(?:ler)?',
    'sigma\\s+(?:male|grindset|boy|rule)',
    'fanum\\s+tax',
    'only\\s+in\\s+ohio',
    'ohio\\s+(?:meme|moment|vibes)',
    'aura\\s+points',
    'ligma',
    'deez\\s+nuts',
    'sugondese',
    'rick\\s*roll',
    'amogus',
    'sus\\s+(?:moment|guy|ka|na)',
    'bruh\\s+moment',
    'lmao',
    'lmfao',
    'rofl',
    'just\\s+kidding',
    'for\\s+fun\\s+only',
    'random\\s+(?:pics|photos|images|selfies)\\s+(?:of\\s+me|lang|ko)',
    'felt\\s+cute',
    'photo\\s+dump',
    'selfie\\s+dump',
    'idk\\s+what\\s+to\\s+(?:put|upload|write)',
    'kekw',
    'copypasta',
    'ratioed',
    'no\\s+cap',
    'sheesh',
    'delulu',
    'fr\\s+fr',
    'idc',
    'tbh',
    'ngl',
    'so\\s+cringe',
    'cringe\\s+moment',
    'gigachad',
    'thicc',
    'asdf(?:gh(?:jkl)?)?',
    'first\\s+upload',
    'test\\s+(?:upload|post|only)',
    'bored\\s+(?:lang|af)',
    'je(?:je)+mon',
    'hahaha+',
    'hehehe+',
    'gg\\s+ez',
    'touch\\s+grass',
    'skill\\s+issue',
    'ez\\s+clap'
].join('|'));

const SAFETY_TROLL_FILIPINO_RE = wordBoundaryRegex([
    'jog\\s+pang(?:\\s+bisaya)?',
    'pang\\s*-?\\s*bisaya',
    'pangbisaya',
    'bisakol',
    'yearner(?:\\s+sa)?',
    'sa\\s+gate\\s+ng',
    'picturan\\s+kita',
    'piktyuran(?:\\s+kita)?',
    'nak\\s+tayo',
    'tayo\\s+ka\\s+(?:diyan|dyan|jan)',
    'pose\\s+ka\\s+(?:diyan|dyan|jan)',
    'pa\\s*-?\\s*picture',
    'papicture',
    'pa\\s*-?\\s*pic',
    'selfie\\s+muna',
    'awra\\s+muna',
    'rampa\\s+muna',
    'trip\\s+lang',
    'trippings',
    'napagtripan',
    'wala\\s+lang',
    'walang\\s+magawa',
    'boring\\s+eh',
    'for\\s+da\\s+ferson',
    'forda(?:\\s+ferson)?',
    'charot',
    'chariz',
    'charing',
    'char\\s+lang',
    'eme(?:\\s+lang)?',
    'joke\\s+lang',
    'biro\\s+lang',
    'kalokohan(?:\\s+lang)?',
    'katuwaan\\s+lang',
    'pampadami',
    'pampalipas',
    'dog\\s*show',
    'dinodogshow',
    'amaccana',
    'awit\\s+lods',
    'sana\\s+all',
    'naol',
    'lodi\\s+cakes',
    'petmalu',
    'werpa',
    '(?:ano|deserve|dasurv|sana\\s+all|ganda|pogi|bida)\\s+yarn',
    'edi\\s+wow',
    'edewow',
    'omsim',
    'boogsh',
    'pak\\s+ganern',
    'dasurv',
    'flex\\s+ko\\s+lang',
    'pa\\s*-?\\s*flex',
    'paflex',
    'jowa(?:\\s+ko)?',
    'crush\\s+kita',
    'relapse\\s+(?:na|lang|ako)',
    'sawi\\s+moment',
    'hugot\\s+lang',
    'kahit\\s+ano(?:\\s+lang)?',
    'ewan\\s+ko',
    'di\\s+ko\\s+alam',
    'basta\\s+lang',
    'test\\s+lang',
    'testing\\s+lang',
    'try\\s+lang',
    'pa\\s*-?\\s*try',
    'subok\\s+lang',
    'sample\\s+lang',
    'wala\\s+akong\\s+maisip',
    'memasabi',
    'mema\\s+lang',
    'mema\\s+upload',
    'pang\\s+post\\s+lang',
    'pampost\\s+lang',
    'wala\\s+naman\\s+to',
    'biro(?:\\s+lang)?',
    'chos(?:a|era)?',
    'choss',
    'keme(?:\\s+lang)?',
    'eklaw',
    'lods?',
    'bes(?:hie|hy)?',
    'mare(?:\\s+ko)?',
    'pare(?:\\s+ko)?',
    'tara(?:\\s+(?:g|na|dito|tayo))',
    'g\\s+ba\\s+(?:tayo|ka)',
    'g\\s+tayo',
    'dedma(?:n|han)?',
    'keri(?:\\s+lang)?',
    'kalerki',
    'skl',
    'share\\s+ko\\s+lang',
    'edi\\s+ikaw\\s+na',
    'sana(?:\\s+all|\\s+ol|\\s+naging)',
    'kaloka',
    'loka(?:\\s+loka)?',
    'nakakaloka',
    'pabebe',
    'pakboy',
    'pakgirl',
    'epal',
    'bida\\s*-?\\s*bida',
    'walang\\s+pake',
    'wala\\s+akong\\s+pake',
    'tamang\\s+(?:post|upload|tambay)',
    'random\\s+lang',
    'wala\\s+lang\\s+post',
    'duck\\s*face\\s+(?:selfie|lang|muna)',
    'photoshoot\\s+(?:lang|muna|ulit)',
    'upload\\s+ko\\s+lang',
    'pang\\s+profile',
    'dp\\s+(?:lang|ko|mo)',
    'papatawa(?:\\s+lang)?',
    'patawa(?:\\s+lang)?',
    'nagpapatawa',
    'basta\\s+(?:post|upload|lang)',
    'wala\\s+lang\\s+to',
    'pampaganda\\s+ng\\s+profile',
    'para\\s+may\\s+post\\s+lang',
    'ayoko\\s+mag\\s+upload'
].join('|'));

const SAFETY_TROLL_NAME_RE = wordBoundaryRegex([
    'test(?:ing)?',
    'asdf(?:gh(?:jkl)?)?',
    'qwer(?:ty)?',
    'zxcv(?:bnm)?',
    'admin',
    'administrator',
    'superuser',
    'root',
    'null',
    'undefined',
    'anonymous',
    'nobody',
    'meme(?:s)?',
    'troll(?:face)?',
    'skibidi',
    'sigma',
    'rizz(?:ler)?',
    'gyatt',
    'amogus',
    'ligma',
    'deez\\s+nuts',
    'ben\\s+dover',
    'mike\\s+oxlong',
    'hugh\\s+jass',
    'charot',
    'chariz',
    'dogshow',
    'yearner',
    'bisakol',
    'pang\\s*-?\\s*bisaya',
    'pangbisaya'
].join('|'));

const SAFETY_LOW_EFFORT_ONLY_RE = /^(?:test|testing|sample|pic|pics|photo|photos|image|img|picture|upload|project|work|none|n\/a|na|null|untitled|idk|me|hi|hello|halo|yo|hey|bruh|lol|xd|uwu|owo|haha+|hehe+|wkwk+|jaja+|ok|okay|dot|luh|wew|hays?|sus|eme|char|charot|keme|mema|prank|joke|kalokohan|asdf|qwer|idk|ewan|basta|wala(?:\s+lang)?|ano|\.+|-+|\?+)$/i;

const SAFETY_KEYBOARD_SMASH_RE = /(?:asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|qazw|wsxe|poiuy|lkjhg|mnbvc)/i;

/* ---------- Laughter, emoji-only and joke-phrase detection ---------- */
const SAFETY_EMOJI_STRIP_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const SAFETY_EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/u;
const SAFETY_LAUGH_EMOJI_RE = /[\u{1F600}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{1F923}\u{1F602}\u{1F606}\u{1F605}\u{1F480}]/u;

const SAFETY_LAUGHTER_TOKEN_RE = /^(?:ha(?:ha)+h?|he(?:he)+|hi(?:hi)+|ho(?:ho)+|hu(?:hu)+|je(?:je)+(?:mon)?|ja(?:ja)+|wk(?:wk)+|kw(?:kw)+|lol+l?|lulz?|lmao+|lmfao|rofl|rotfl|xd+|kekw|bruh|sheesh|nyaha(?:ha)*)$/i;
const SAFETY_JOKE_FILLER_TOKEN_RE = /^(?:a|an|the|lang|only|just|so|very|ng|na|ba|talaga|haha|joke|jokes|char|charot|eme|keme|lods|bes|beshie|mare|pare|dude|bro|bruh|guys|syempre|wala|walang)$/i;

const SAFETY_JOKE_PHRASE_RE = wordBoundaryRegex([
    'joke\\s+(?:lang|only|ba|to|tayo)',
    'it\'?s\\s+a\\s+joke',
    'it\\s+s\\s+a\\s+(?:joke|meme|prank)',
    'biro\\s+lang',
    'char\\s+lang',
    'charot(?:\\s+lang)?',
    'keme(?:\\s+lang)?',
    'just\\s+(?:a\\s+)?(?:joke|kidding)',
    'jk(?:\\s+lang)?',
    'kidding(?:\\s+lang)?',
    'first\\s+upload',
    'test\\s+(?:upload|post|only|lang)',
    'sample\\s+only',
    'insert\\s+(?:text|something)\\s+here',
    'bored\\s+(?:lang|af)',
    'random\\s+(?:lang|post|upload)'
].join('|'));

/* Personal, social, romantic and gaming talk that does not belong in a
   project description. Used by the description check and the server guard. */
const SAFETY_NON_ACADEMIC_RE = wordBoundaryRegex([
    'chismis(?:an)?',
    'tsismis(?:an)?',
    'gossip(?:ing)?',
    'kilig',
    'landi(?:han)?',
    'flirt(?:ing)?',
    'selfie(?:s)?',
    'ootd',
    'outfit\\s+of\\s+the\\s+day',
    'mobile\\s+legends',
    'mlbb',
    'valorant',
    'dota(?:\\s*2)?',
    'roblox',
    'tiktok(?:s)?',
    'codm',
    'call\\s+of\\s+duty',
    'genshin',
    'my\\s+(?:crush|ex|bf|gf|boyfriend|girlfriend)',
    'crush\\s+(?:ko|niya)',
    'jowa\\s+(?:ko|niya)',
    'ex\\s+ko',
    'boyfriend\\s+ko',
    'girlfriend\\s+ko',
    'barkada',
    'inuman',
    'gimik',
    'gimmick',
    'birthday\\s+ko',
    'random\\s+(?:na\\s+)?(?:litrato|picture|pic)',
    'wala\\s+(?:akong|talagang)\\s+maisip'
].join('|'));

function hasEmojiOnly(raw) {
    const text = String(raw || '').trim();
    if (!text || !SAFETY_EMOJI_RE.test(text)) return false;
    const spoken = text.replace(SAFETY_EMOJI_STRIP_RE, '').replace(/[\s\p{P}\p{S}]/gu, '');
    return spoken.length === 0;
}

function containsLaughter(raw) {
    const text = String(raw || '');
    if (!text) return false;
    if (SAFETY_LAUGH_EMOJI_RE.test(text)) return true;
    return text
        .split(/[^a-zA-Z]+/)
        .some(token => token.length >= 4 && SAFETY_LAUGHTER_TOKEN_RE.test(token));
}

/**
 * True when the entry is only laughter, emoji, or joke reaction filler
 * (English, Filipino, Tagalog, Bisaya, Taglish).
 */
function looksLikeJokeOnly(raw) {
    const text = stripZeroWidthAndDiacritics(String(raw || '')).trim();
    if (!text) return false;
    if (hasEmojiOnly(text)) return true;

    const plain = text
        .replace(SAFETY_EMOJI_STRIP_RE, ' ')
        .replace(/[_*~|`]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    if (!plain) return true;

    const tokens = plain.split(/[^a-z0-9']+/).filter(Boolean);
    if (!tokens.length) return false;

    // Entire entry is laughter / reaction filler: "hahaha", "haha charot lang", "lmao bruh".
    if (
        tokens.length <= 8 &&
        tokens.every(t => SAFETY_LAUGHTER_TOKEN_RE.test(t) || SAFETY_JOKE_FILLER_TOKEN_RE.test(t))
    ) {
        return tokens.some(t => SAFETY_LAUGHTER_TOKEN_RE.test(t));
    }

    // Short entry that keeps laughing: "HAHAHAHA so funny", "jejeje".
    if (tokens.length <= 6 && /(?:ha|he|hi|ho|je|ja|wk|kw){3,}/i.test(plain)) return true;

    return false;
}

function looksLikeGibberish(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return false;

    const alnum = trimmed.replace(/[^a-z0-9]/gi, '');
    if (alnum.length === 0) return true;

    // Excessive single character repetition like "aaaaa", "hahahaha", "111111"
    if (/([a-z0-9])\1{4,}/i.test(trimmed)) return true;
    if (/^(?:ha|he|hi|ho|ja|wk|kk){3,}$/i.test(alnum)) return true;

    // Check each word on its own. Joining words together would flag normal
    // phrases like "concepts through" (6 consonants across the space).
    const words = trimmed.split(/\s+/).filter(Boolean);
    const cleanWords = words.map(w => w.replace(/[^a-z0-9]/gi, '')).filter(Boolean);

    // Classic keyboard row smash
    if (cleanWords.some(w => SAFETY_KEYBOARD_SMASH_RE.test(w))) return true;

    // Six or more consonants in a row in one word (e.g. "asdkjhaskjdh") is not a real word.
    if (cleanWords.some(w => /[bcdfghjklmnpqrstvwxz]{6,}/i.test(w))) return true;

    // Long word with zero vowels (e.g. "bcdfghjklm") - ignore short acronyms/tags <= 5 chars like "STEM", "HTML", "CSS", "ICT"
    const hasImpossibleWord = words.some(w => {
        const letters = w.replace(/[^a-z]/gi, '');
        return letters.length >= 7 && !/[aeiouy]/i.test(letters);
    });
    if (hasImpossibleWord) return true;

    return false;
}

/**
 * Inspects arbitrary text locally across English and Filipino/Bisaya/Taglish.
 * @param {string} rawText
 * @param {object} options - { context: 'general'|'featured'|'project'|'name'|'profile_text'|'feedback'|'avatar', urls?: string[] }
 */
function inspectTextSafety(rawText, options = {}) {
    const context = options.context || 'general';
    const raw = String(rawText || '').trim();
    const reasons = [];

    // 1. Check any explicit URLs + URLs embedded in text
    const urls = [
        ...(Array.isArray(options.urls) ? options.urls : []),
        ...extractUrlsFromText(raw)
    ];
    for (const u of urls) {
        const urlIssue = inspectUrlSafety(u);
        if (urlIssue && !reasons.includes(urlIssue)) {
            reasons.push(urlIssue);
        }
    }

    if (raw) {
        const variants = buildSafetyVariants(raw);

        const matchesAny = re => variants.some(v => re.test(v));

        // Jokes, memes, laughter-only and emoji-only entries are never schoolwork.
        if (looksLikeJokeOnly(raw)) {
            if (context === 'name') {
                return {
                    flagged: true,
                    reasons: ['Please enter a real, respectful name (no jokes, memes, or placeholder text).'],
                    academic: null,
                    obvious: true
                };
            }
            return {
                flagged: false,
                reasons: [],
                academic: {
                    relevant: false,
                    reason: 'This entry is only laughter, emoji, or a joke. Please write genuine academic content.'
                },
                obvious: true
            };
        }

        if (matchesAny(SAFETY_EN_PROFANITY_RE) || matchesAny(SAFETY_FILIPINO_PROFANITY_RE)) {
            reasons.push('Contains profanity or offensive language (English or Filipino), which is not allowed.');
        }
        if (matchesAny(SAFETY_EN_NSFW_RE) || matchesAny(SAFETY_FILIPINO_NSFW_RE)) {
            reasons.push('Contains sexual, adult, or vulgar language not appropriate for a school portfolio.');
        }
        if (matchesAny(SAFETY_EN_SLURS_HATE_RE) || matchesAny(SAFETY_FILIPINO_SLURS_HARASSMENT_RE)) {
            reasons.push('Contains slurs, regional insults, or harassing language.');
        }
        if (matchesAny(SAFETY_THREAT_SELF_HARM_RE)) {
            reasons.push('Contains threatening or unsafe language.');
        }

        if (reasons.length > 0) {
            return { flagged: true, reasons, academic: null, obvious: true };
        }

        // 2. Context-specific name checks
        if (context === 'name') {
            if (extractUrlsFromText(raw).length || /(?:www\.|\.(?:com|net|org|ph|io|xyz))/i.test(raw)) {
                return {
                    flagged: true,
                    reasons: ['Names cannot contain links or website addresses.'],
                    academic: null,
                    obvious: true
                };
            }
            if (/[0-9@#$%^&*=+<>\\/|{}[\]~]/.test(raw)) {
                return {
                    flagged: true,
                    reasons: ['Please enter your real name without numbers or special symbols.'],
                    academic: null,
                    obvious: true
                };
            }
            if (
                matchesAny(SAFETY_TROLL_NAME_RE) ||
                matchesAny(SAFETY_TROLL_EN_RE) ||
                matchesAny(SAFETY_TROLL_FILIPINO_RE) ||
                matchesAny(SAFETY_JOKE_PHRASE_RE) ||
                SAFETY_EMOJI_RE.test(raw) ||
                containsLaughter(raw) ||
                looksLikeGibberish(raw)
            ) {
                return {
                    flagged: true,
                    reasons: ['Please enter a real, respectful name (no jokes, memes, or placeholder text).'],
                    academic: null,
                    obvious: true
                };
            }
            const letterCount = stripZeroWidthAndDiacritics(raw).replace(/[^a-z]/gi, '').length;
            if (letterCount < (options.allowShort ? 1 : 2)) {
                return {
                    flagged: true,
                    reasons: ['Please enter a valid name using real letters.'],
                    academic: null,
                    obvious: true
                };
            }
            return { flagged: false, reasons: [], academic: null, obvious: false };
        }

        // 3. Context-specific troll / meme / non-academic / gibberish checks
        if (context === 'general' || context === 'featured' || context === 'project' || context === 'profile_text' || context === 'feedback') {
            if (
                matchesAny(SAFETY_TROLL_FILIPINO_RE) ||
                matchesAny(SAFETY_TROLL_EN_RE) ||
                matchesAny(SAFETY_JOKE_PHRASE_RE) ||
                matchesAny(SAFETY_NON_ACADEMIC_RE) ||
                containsLaughter(raw)
            ) {
                return {
                    flagged: false,
                    reasons: [],
                    academic: {
                        relevant: false,
                        reason: 'This looks like a joke, personal post, game talk, or casual slang (English or Filipino). Please write genuine academic content.'
                    },
                    obvious: true
                };
            }
            if (context !== 'general' && looksLikeGibberish(raw)) {
                return {
                    flagged: false,
                    reasons: [],
                    academic: {
                        relevant: false,
                        reason: 'This text looks like random characters or keyboard-smash gibberish. Please describe your real schoolwork.'
                    },
                    obvious: true
                };
            }
        }

        // 4. Featured work caption clarity check
        if (context === 'featured') {
            const alnum = stripZeroWidthAndDiacritics(raw).replace(/[^a-z0-9]/gi, '');
            const words = raw.split(/\s+/).filter(Boolean);
            if (SAFETY_LOW_EFFORT_ONLY_RE.test(raw) || alnum.length < 5 || (words.length < 2 && alnum.length < 9)) {
                return {
                    flagged: false,
                    reasons: [],
                    academic: {
                        relevant: false,
                        reason: 'Please enter a clear caption describing your school project (e.g., "Science fair prototype - solar water heater").'
                    },
                    obvious: true
                };
            }
        }

        // 5. Project upload minimum quality check
        if (context === 'project') {
            const titleText = String(options.title || '').trim();
            const descText = String(options.desc || '').trim();
            if (titleText && (SAFETY_LOW_EFFORT_ONLY_RE.test(titleText) || looksLikeGibberish(titleText))) {
                return {
                    flagged: false,
                    reasons: [],
                    academic: {
                        relevant: false,
                        reason: 'Please enter a real academic project title (avoid "test", jokes, or random letters).'
                    },
                    obvious: true
                };
            }
            if (descText && (SAFETY_LOW_EFFORT_ONLY_RE.test(descText) || looksLikeGibberish(descText))) {
                return {
                    flagged: false,
                    reasons: [],
                    academic: {
                        relevant: false,
                        reason: 'Please write a genuine description explaining your project.'
                    },
                    obvious: true
                };
            }
        }
    } else if (context === 'featured') {
        return {
            flagged: false,
            reasons: [],
            academic: {
                relevant: false,
                reason: 'Please add a short caption describing your featured school project before uploading.'
            },
            obvious: true
        };
    }

    if (reasons.length > 0) {
        return { flagged: true, reasons, academic: null, obvious: true };
    }

    return { flagged: false, reasons: [], academic: null, obvious: false };
}

/**
 * Checks whether stored public text (like a featured caption or project title)
 * is safe and non-troll for public showcase display.
 * Uses only high-confidence rules so legitimate existing works are never hidden.
 */
function isPublicDisplayAllowed(rawText) {
    const raw = String(rawText || '').trim();
    if (!raw) return true;
    const variants = buildSafetyVariants(raw);
    const matchesAny = re => variants.some(v => re.test(v));

    if (
        matchesAny(SAFETY_EN_PROFANITY_RE) ||
        matchesAny(SAFETY_EN_NSFW_RE) ||
        matchesAny(SAFETY_EN_SLURS_HATE_RE) ||
        matchesAny(SAFETY_FILIPINO_PROFANITY_RE) ||
        matchesAny(SAFETY_FILIPINO_SLURS_HARASSMENT_RE) ||
        matchesAny(SAFETY_FILIPINO_NSFW_RE) ||
        matchesAny(SAFETY_THREAT_SELF_HARM_RE) ||
        matchesAny(SAFETY_TROLL_FILIPINO_RE) ||
        matchesAny(SAFETY_TROLL_EN_RE) ||
        matchesAny(SAFETY_JOKE_PHRASE_RE) ||
        looksLikeJokeOnly(raw) ||
        containsLaughter(raw)
    ) {
        return false;
    }
    return true;
}

/* Every public text field of a work, so a bad word cannot hide in a tag,
   skill, reflection, filename or link while the title looks clean. */
function workSafetyTexts(item) {
    if (!item) return [];
    const texts = [];
    const push = value => {
        if (value == null) return;
        if (Array.isArray(value)) { value.forEach(push); return; }
        if (typeof value === 'object') {
            push(value.prompt);
            push(value.answer);
            push(value.text);
            push(value.name);
            return;
        }
        const text = String(value).trim();
        if (text) texts.push(text);
    };
    push(item.title);
    push(item.desc);
    push(item.description);
    push(item.groupTitle);
    push(item.group_title);
    push(item.fileName);
    push(item.file_name);
    push(item.tags);
    push(item.skills);
    push(item.reflection);
    push(item.liveUrl);
    push(item.live_url);
    push(item.teamsUrl);
    push(item.teams_url);
    return texts;
}

/* True when a work may appear to other users (teachers, parents, guests).
   An admin restore (safety_override) always wins. */
function isWorkPubliclyAllowed(item) {
    if (!item) return true;
    if (item.safetyOverride === true || item.safety_override === true) return true;
    if (typeof isPublicDisplayAllowed !== 'function') return true;
    return workSafetyTexts(item).every(text => isPublicDisplayAllowed(text));
}

/* ---------- obvious non-academic filenames + local text scan ---------- */
function findObviousNonAcademic(files, metaText, options = {}) {
    const names = Array.from(files || []).map(file => file.name || '');

    for (const name of names) {
        const nameVariants = buildSafetyVariants(name);
        if (
            SAFETY_MEME_NAME.test(name) ||
            SAFETY_JOKE_PHRASE_RE.test(name) ||
            nameVariants.some(v =>
                SAFETY_EN_PROFANITY_RE.test(v) ||
                SAFETY_EN_NSFW_RE.test(v) ||
                SAFETY_FILIPINO_PROFANITY_RE.test(v) ||
                SAFETY_FILIPINO_SLURS_HARASSMENT_RE.test(v) ||
                SAFETY_FILIPINO_NSFW_RE.test(v) ||
                SAFETY_TROLL_EN_RE.test(v) ||
                SAFETY_TROLL_FILIPINO_RE.test(v)
            ) ||
            looksLikeJokeOnly(name)
        ) {
            return {
                flagged: true,
                reasons: [`The filename "${name}" contains inappropriate or troll wording.`],
                academic: null,
                obvious: true
            };
        }
    }

    const textCheck = inspectTextSafety(metaText, options);
    if (textCheck.flagged || (textCheck.academic && textCheck.academic.relevant === false)) {
        return textCheck;
    }

    return null;
}

/* ---------- text-only check entry ---------- */
/**
 * Validates text inputs (names, bios, captions, teacher comments, URLs).
 * Returns { flagged, reasons, academic, obvious, unavailable }.
 */
async function checkTextSafety(text, options = {}) {
    const local = inspectTextSafety(text, options);
    if (local.flagged || (local.academic && local.academic.relevant === false)) {
        return { ...local, unavailable: false };
    }

    // For unauthenticated flows (signup) or when remote is explicitly skipped, return local verdict immediately
    if (options.remote !== true) {
        return { flagged: false, reasons: [], academic: null, obvious: false, unavailable: false };
    }

    const cleanText = String(text || '').trim().slice(0, SAFETY_MAX_TEXT);
    if (!cleanText || typeof sb === 'undefined' || !sb?.functions) {
        return { flagged: false, reasons: [], academic: null, obvious: false, unavailable: false };
    }

    try {
        const { data, error } = await sb.functions.invoke(SAFETY_FUNCTION, {
            body: { text: cleanText, images: [], videos: [] }
        });
        if (error || !data || data.error) throw error || new Error(data?.error || 'Unavailable');

        return {
            flagged: !!data.flagged,
            reasons: Array.isArray(data.reasons) ? data.reasons : [],
            unavailable: false,
            academic: data.academic && typeof data.academic === 'object' ? data.academic : null,
            obvious: false
        };
    } catch {
        return { flagged: false, reasons: [], unavailable: true, academic: null, obvious: false };
    }
}

/* ---------- main upload entry ---------- */
/**
 * Scans files + text locally (English + Filipino/Bisaya/Taglish) and with
 * the moderation Edge Function.
 * Returns { flagged, reasons, unavailable, academic, obvious }.
 */
async function checkUploadSafety(files, metaText, options = {}) {
    const obvious = findObviousNonAcademic(files, metaText, options);
    if (obvious) {
        return {
            flagged: !!obvious.flagged,
            reasons: Array.isArray(obvious.reasons) ? obvious.reasons : [],
            unavailable: false,
            academic: obvious.academic || null,
            obvious: true
        };
    }

    const payload = await buildSafetyPayload(files, metaText);

    // Inspect extracted document text (PDF / DOCX / TXT / HTML) locally as well
    if (payload.text) {
        const extractedCheck = inspectTextSafety(payload.text, {
            context: 'general',
            urls: options.urls
        });
        if (extractedCheck.flagged) {
            return {
                flagged: true,
                reasons: extractedCheck.reasons,
                unavailable: false,
                academic: null,
                obvious: true
            };
        }
        // Document text only blocks on hard safety issues (profanity, slurs,
        // threats, unsafe links). Joke/meme relevance for document contents is
        // left to the AI pass, so genuine coursework quoting slang is not blocked.
    }

    const hasVideoFrames = payload.videos.some(v => v.frames.length);
    const hasMedia = payload.images.length > 0 || hasVideoFrames;

    if (!payload.text && payload.images.length === 0 && !hasVideoFrames) {
        return { flagged: false, reasons: [], unavailable: false, academic: null, obvious: false };
    }

    // The Edge Function checks up to 3 images and 2 videos per call. Split
    // bigger uploads so every file is checked, not only the first few.
    const imageBatches = [];
    for (let i = 0; i < Math.max(1, Math.ceil(payload.images.length / SAFETY_MAX_IMAGES)); i++) {
        imageBatches.push(payload.images.slice(i * SAFETY_MAX_IMAGES, (i + 1) * SAFETY_MAX_IMAGES));
    }
    const videoBatches = [];
    for (let i = 0; i < Math.max(1, Math.ceil(payload.videos.length / 2)); i++) {
        videoBatches.push(payload.videos.slice(i * 2, (i + 1) * 2));
    }
    const batchCount = Math.max(imageBatches.length, videoBatches.length);
    const chunks = [];
    for (let i = 0; i < batchCount; i++) {
        chunks.push({
            text: i === 0 ? payload.text : '',
            images: imageBatches[i] || [],
            videos: videoBatches[i] || []
        });
    }

    const reasons = [];
    let flagged = false;
    let academic = null;

    try {
        for (const chunk of chunks) {
            const chunkVideoFrames = chunk.videos.some(v => v.frames.length);
            let { data, error } = await sb.functions.invoke(SAFETY_FUNCTION, { body: chunk });
            if (error) throw error;
            if (!data) throw new Error('Empty response');
            if (data.error) throw new Error(data.error);

            // An older deployed function has no video pass; send the frames as stills instead.
            if (chunkVideoFrames && !data.flagged && !(data.checks && 'video' in data.checks)) {
                const frames = chunk.videos.flatMap(v => v.frames);
                const retry = await sb.functions.invoke(SAFETY_FUNCTION, {
                    body: {
                        text: chunk.text,
                        images: [...frames, ...chunk.images].slice(0, 4)
                    }
                });
                if (retry.error) throw retry.error;
                if (!retry.data) throw new Error('Empty response');
                if (retry.data.error) throw new Error(retry.data.error);
                data = retry.data;
            }

            // If the picture or video pass failed, that media was never checked.
            const checks = data.checks && typeof data.checks === 'object' ? data.checks : null;
            if (checks) {
                if (chunk.images.length && checks.vision === 'failed') {
                    throw new Error('The picture safety check did not run.');
                }
                if (chunkVideoFrames && checks.video === 'failed') {
                    throw new Error('The video safety check did not run.');
                }
            }

            if (data.flagged) flagged = true;
            (Array.isArray(data.reasons) ? data.reasons : []).forEach(reason => {
                if (reason && !reasons.includes(reason)) reasons.push(reason);
            });
            if (!academic && data.academic && typeof data.academic === 'object' && data.academic.relevant !== null) {
                academic = data.academic;
            }
        }

        return {
            flagged,
            reasons,
            unavailable: false,
            academic,
            obvious: false
        };
    } catch (err) {
        console.warn('Safety AI unavailable:', err.message || err);
        if (hasMedia) {
            // Never let a picture or video through when it was not checked.
            return {
                flagged: false,
                reasons: ['The safety check could not finish for this file, so nothing was uploaded. Please try again in a moment.'],
                unavailable: true,
                academic: null,
                obvious: false
            };
        }
        console.warn('Safety AI unavailable - local bilingual filter passed for text only.');
        return { flagged: false, reasons: [], unavailable: false, academic: null, obvious: false };
    }
}

/* ---------- originality / plagiarism check ---------- */
function plagiarismSafeUrl(value) {
    try {
        const url = new URL(String(value || ''));
        return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch {
        return '';
    }
}

async function buildPlagiarismText(files, metaText) {
    const texts = [];
    const meta = String(metaText || '').trim();
    if (meta) texts.push(meta);

    for (const file of Array.from(files || [])) {
        const type = file.type || '';
        try {
            if (/pdf$/i.test(type) || /\.pdf$/i.test(file.name)) {
                texts.push(await extractPdfText(file));
                continue;
            }

            if (/wordprocessingml/i.test(type) || /\.docx$/i.test(file.name)) {
                texts.push(await extractDocxText(file));
                continue;
            }

            if (SAFETY_TEXT_EXTENSIONS.test(file.name) || type.startsWith('text/')) {
                const raw = await file.slice(0, 20000).text();
                texts.push(raw.slice(0, 6000));
            } else {
                // Media, archives and any other binary file cannot be read as text.
                // The file name is deliberately not searched: pictures are compared
                // by how they look in the reverse image check below.
            }
        } catch (err) {
            console.warn(`Originality check could not read ${file.name}:`, err.message || err);
        }
    }

    return texts.filter(Boolean).join('\n').replace(/\s+/g, ' ').trim().slice(0, PLAGIARISM_MAX_CHARS);
}

/* ---------- copied-file origin check (local, costs no search credits) ---------- */
// A file saved from the internet can keep traces of where it came from inside
// the image itself (XMP/IPTC licensing, "derived from" links). The file name is
// not used: a picture is judged by how it looks, through the web check below.
const IMAGE_CREDIT_PATTERN = /(getty images|shutterstock|istockphoto|adobe stock|depositphotos|dreamstime|alamy|123rf|pexels|unsplash|pixabay|reuters|associated press|ap images|flickr|stockphoto)/i;

// Reads the start of an image and reports the origin hints written inside it.
// XMP and IPTC live near the start of a JPEG/PNG, so 200 KB is plenty.
async function readImageMetadataHints(file) {
    if (!file || !/^image\//i.test(file.type || '')) return '';
    try {
        const buffer = await file.slice(0, 200000).arrayBuffer();
        const raw = new TextDecoder('latin1').decode(buffer);
        const hints = [];

        const derived = /xmpMM:DerivedFrom[\s\S]{0,240}/i.exec(raw);
        if (derived) {
            const url = /https?:\/\/[\x21-\x7e]{6,120}/.exec(derived[0]);
            hints.push(url ? `derived from ${url[0]}` : 'derived from another document');
        }

        const agency = IMAGE_CREDIT_PATTERN.exec(raw);
        if (agency) hints.push(`licensing metadata: ${agency[0]}`);

        const credit = /(plus:Licensor|photoshop:Credit|xmpRights:WebStatement)[\s\S]{0,140}/i.exec(raw);
        if (credit) {
            const value = credit[0].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
            if (value) hints.push(`credit metadata: ${value}`);
        }

        return hints.join('; ').slice(0, 400);
    } catch (err) {
        return '';
    }
}

/**
 * Reads the origin traces stored inside an image (licensing and "derived from"
 * metadata). Returns { risk: 'high' | 'medium', reason } or null.
 */
async function inspectFileOrigin(files) {
    for (const file of Array.from(files || [])) {
        const hints = await readImageMetadataHints(file);
        if (!hints) continue;
        if (/derived from https?:|licensing metadata|credit metadata/i.test(hints)) {
            return {
                risk: 'high',
                reason: `The image itself records where it came from: ${hints}. A photo you took yourself does not carry that information, so this looks like a copy downloaded from the internet. Choose a photo you took yourself.`
            };
        }
        return {
            risk: 'medium',
            reason: `The image's metadata says it was made from another document: ${hints}. Upload it only if you have the right to use it, and cite the original source.`
        };
    }

    return null;
}

function originalityOriginResult(origin) {
    const high = origin?.risk === 'high';
    return {
        checked: true,
        risk: high ? 'high' : 'medium',
        score: high ? 95 : 45,
        summary: origin?.reason || 'This file may have been downloaded from the internet.',
        matches: [],
        origin: 'file'
    };
}

/* ---------- reverse image search (the picture itself, compared with the web) ---------- */
// The image is shrunk to something the free reverse-image service accepts (JPG
// under 500 KB) and its 64-bit visual fingerprint is computed locally. A copy
// that was only resized or re-saved still matches that fingerprint.
const REVERSE_IMAGE_MAX_FILES = 2;
const REVERSE_IMAGE_MAX_SIDE = 1000;
const REVERSE_IMAGE_MAX_BYTES = 480000;
const REVERSE_IMAGE_HASH_DISTANCE = 6;
const REVERSE_IMAGE_SIGNATURE_MATCH = 0.92;

function isReverseSearchableImage(file) {
    return !!file && /^image\/(jpe?g|png|webp)$/i.test(String(file.type || ''));
}

async function loadSearchImage(source) {
    if (typeof source === 'string') {
        const response = await fetch(source);
        if (!response.ok) throw new Error('The matching image could not be loaded.');
        return loadSearchImage(await response.blob());
    }
    if (typeof createImageBitmap === 'function') return createImageBitmap(source);
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(source);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The image could not be read.')); };
        img.src = url;
    });
}

function imageSize(image) {
    return {
        width: Math.max(1, Number(image.naturalWidth || image.width) || 1),
        height: Math.max(1, Number(image.naturalHeight || image.height) || 1)
    };
}

function drawImageOnCanvas(image, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser could not read this image.');
    context.drawImage(image, 0, 0, width, height);
    return canvas;
}

function canvasToJpeg(canvas, quality) {
    return new Promise(resolve => {
        if (typeof canvas.toBlob !== 'function') {
            resolve(null);
            return;
        }
        canvas.toBlob(resolve, 'image/jpeg', quality);
    });
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = () => reject(new Error('The image could not be read.'));
        reader.readAsDataURL(blob);
    });
}

// Difference hash of what the picture looks like: 64 bits from the brightness
// changes across a 9x8 grey version. Two copies of one image stay within a few
// bits of each other, even when one was resized or re-compressed.
function visualHash(image) {
    const canvas = drawImageOnCanvas(image, 9, 8);
    const { data } = canvas.getContext('2d').getImageData(0, 0, 9, 8);
    const brightness = (x, y) => {
        const i = (y * 9 + x) * 4;
        return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    };
    let bits = '';
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            bits += brightness(x, y) > brightness(x + 1, y) ? '1' : '0';
        }
    }
    return bits;
}

function visualHashDistance(a, b) {
    if (!a || !b || a.length !== b.length) return 64;
    let different = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) different++;
    return different;
}

// 32x32 grey pattern with brightness normalised. A resized or re-saved copy
// keeps the same pattern (high correlation), even when a few hash bits change.
function imageSignature(image) {
    const canvas = drawImageOnCanvas(image, 32, 32);
    const { data } = canvas.getContext('2d').getImageData(0, 0, 32, 32);
    const gray = [];
    for (let i = 0; i < 32 * 32; i++) {
        gray.push(data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114);
    }
    const mean = gray.reduce((sum, value) => sum + value, 0) / gray.length;
    const spread = Math.sqrt(gray.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / gray.length) || 1;
    return gray.map(value => (value - mean) / spread);
}

function signatureCorrelation(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) return 0;
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum / a.length;
}

async function prepareReverseSearchImage(file) {
    const bitmap = await loadSearchImage(file);
    try {
        const { width, height } = imageSize(bitmap);
        const longest = Math.max(width, height);
        const scale = Math.min(1, REVERSE_IMAGE_MAX_SIDE / longest);
        const startWidth = Math.max(1, Math.round(width * scale));
        const startHeight = Math.max(1, Math.round(height * scale));

        const attempts = [
            [startWidth, startHeight, 0.8],
            [Math.round(startWidth * 0.75), Math.round(startHeight * 0.75), 0.7],
            [Math.round(startWidth * 0.55), Math.round(startHeight * 0.55), 0.6]
        ];

        for (const [w, h, quality] of attempts) {
            const canvas = drawImageOnCanvas(bitmap, Math.max(1, w), Math.max(1, h));
            const blob = await canvasToJpeg(canvas, quality);
            if (blob && blob.size <= REVERSE_IMAGE_MAX_BYTES) {
                return {
                    data: await blobToBase64(blob),
                    hash: visualHash(bitmap),
                    signature: imageSignature(bitmap),
                    aspect: width / height
                };
            }
        }
        return null;
    } finally {
        if (typeof bitmap.close === 'function') bitmap.close();
    }
}

async function prepareReverseSearchImages(files) {
    const images = Array.from(files || []).filter(isReverseSearchableImage).slice(0, REVERSE_IMAGE_MAX_FILES);
    const prepared = [];
    for (const file of images) {
        try {
            const item = await prepareReverseSearchImage(file);
            if (item) prepared.push({ ...item, name: String(file.name || 'photo.jpg').slice(0, 120) });
        } catch (err) {
            console.warn('[originality] This image could not be prepared for the web check:', err.message || err);
        }
    }
    return prepared;
}

// True when a page's picture is the same picture as the upload: same shape and
// only a few bits apart, i.e. the same file resized or re-saved.
async function isSamePicture(thumbnail, preparedImages) {
    if (!thumbnail || !preparedImages.length) return false;
    const image = await loadSearchImage(thumbnail);
    try {
        const { width, height } = imageSize(image);
        const aspect = width / height;
        const hash = visualHash(image);
        const signature = imageSignature(image);
        return preparedImages.some(item =>
            item.aspect > 0 &&
            Math.abs(item.aspect / aspect - 1) <= 0.12 &&
            (visualHashDistance(item.hash, hash) <= REVERSE_IMAGE_HASH_DISTANCE ||
                signatureCorrelation(item.signature, signature) >= REVERSE_IMAGE_SIGNATURE_MATCH)
        );
    } finally {
        if (typeof image.close === 'function') image.close();
    }
}

/**
 * Turns the reverse image search answer into a verdict. A published copy of the
 * same picture is blocking; pictures that merely look alike are only a warning.
 */
async function reviewImageMatches(data, preparedImages) {
    const exact = (Array.isArray(data?.imageMatches) ? data.imageMatches : [])
        .map(match => ({
            title: String(match?.title || 'Matching page').slice(0, 160),
            url: plagiarismSafeUrl(match?.url),
            evidence: '',
            similarity: String(match?.similarity || 'The same picture appears on this page.').slice(0, 120)
        }))
        .filter(match => match.url);

    if (exact.length) {
        return {
            checked: true,
            risk: 'high',
            similarCount: 0,
            summary: `This exact picture is already published on the internet (${exact.length} page${exact.length === 1 ? '' : 's'} found), so it was not uploaded. Using a picture from the internet as your own work is plagiarism.`,
            matches: exact.slice(0, 5)
        };
    }

    const similar = Array.isArray(data?.similarMatches) ? data.similarMatches : [];
    let similarCount = 0;
    for (const item of similar.slice(0, 6)) {
        const page = {
            title: String(item?.title || 'Similar image').slice(0, 160),
            url: plagiarismSafeUrl(item?.url)
        };
        if (!page.url) continue;
        similarCount++;

        let identical = false;
        try {
            identical = await isSamePicture(item?.thumbnail, preparedImages);
        } catch (err) {
            identical = false;
        }

        if (identical) {
            return {
                checked: true,
                risk: 'high',
                similarCount,
                summary: 'This is the same picture that is already published on the internet (it was only resized or re-saved), so it was not uploaded. Using a picture from the internet as your own work is plagiarism.',
                matches: [{ ...page, evidence: '', similarity: 'The same picture appears on this page.' }]
            };
        }
    }

    if (similarCount) {
        return {
            checked: true,
            risk: 'medium',
            similarCount,
            summary: 'This picture looks like images that are already on the internet. If you took or drew it yourself you can continue; if you found it online, choose your own file or cite the source.',
            matches: []
        };
    }

    return { checked: !!data?.imageChecked, risk: 'low', similarCount: 0, summary: '', matches: [] };
}

/**
 * Runs a web-backed originality check: the uploaded pictures are compared with
 * the public web by how they look, and readable text word by word. This is a
 * warning aid, not a plagiarism verdict, and an unavailable check never blocks
 * an upload.
 * @returns {Promise<{checked: boolean, unavailable?: boolean, skipped?: boolean, risk?: string, score?: number, summary?: string, matches?: Array<object>}>}
 */
async function checkPlagiarism(files, metaText, options = {}) {
    // A picture was chosen, so the student must be told when it was never
    // compared with the internet instead of being let through silently.
    const pictureRequested = Array.from(files || []).some(isReverseSearchableImage);
    const result = await runPlagiarismCheck(files, metaText, options);
    if (pictureRequested && result && result.pictureChecked !== true) {
        const why = result.skipped
            ? 'the originality check never ran'
            : result.unavailable
                ? 'the picture checker could not be reached or its free credits are used up'
                : 'the picture could not be prepared for the web check (JPG, PNG or WebP under 25 MB works best)';
        console.warn(`[originality] PICTURE NOT CHECKED - ${why}. The upload is blocked because this picture was never compared with the internet.`);
        result.pictureRequested = true;
        result.pictureUnchecked = true;
    }
    return result;
}

async function runPlagiarismCheck(files, metaText, options = {}) {
    const text = await buildPlagiarismText(files, metaText);
    const fileInfo = Array.from(files || []).map(file => ({
        name: String(file.name || '').slice(0, 200),
        type: String(file.type || '').slice(0, 100),
        size: Number(file.size) || 0
    }));

    // Check the files themselves first: a copied file is blocked here, without
    // waiting for a web search that may be out of credits or offline.
    const origin = await inspectFileOrigin(files);
    if (origin && origin.risk === 'high') {
        console.info(`[originality] Blocked, the file was copied from the internet: ${origin.reason}`);
        return originalityOriginResult(origin);
    }
    if (origin) console.info(`[originality] File origin warning: ${origin.reason}`);

    // Compare what the pictures look like with the public web. A copied photo is
    // recognised from its pixels and from Google Lens matches, never from its name.
    const preparedImages = await prepareReverseSearchImages(files);

    // The uploaded file drives this check: a photo, scan, video or archive has
    // no readable text, but its name and origin still reveal a downloaded copy.
    console.info(
        `[originality] Checking ${fileInfo.length} uploaded file(s) and ${text.length} character(s) of readable text.`,
        fileInfo.map(file => file.name)
    );

    if (!fileInfo.length && text.length < PLAGIARISM_MIN_CHARS) {
        console.info(`[originality] Skipped: no file was chosen and there are fewer than ${PLAGIARISM_MIN_CHARS} readable characters.`);
        return { checked: false, skipped: true, reason: 'Add more written detail to run an originality check.' };
    }

    // Reuse a cached result for identical files and text to avoid burning free search credits.
    const imageKey = preparedImages.map(item => item.hash).join('|');
    const cacheKey = String(options.title || '') + '\u0000' + imageKey + '\u0000' + (origin?.reason || '') + '\u0000' + text;
    const cached = getCachedPlagiarismResult(cacheKey);
    if (cached) {
        console.info('[originality] Reused the cached result for this exact text.');
        return cached;
    }

    if (typeof sb === 'undefined' || !sb?.functions) {
        console.warn('[originality] Supabase client is not available on this page, so the web comparison was skipped.');
        if (origin) {
            const r = originalityOriginResult(origin);
            cachePlagiarismResult(cacheKey, r);
            return r;
        }
        const r = { checked: false, unavailable: true };
        cachePlagiarismResult(cacheKey, r);
        return r;
    }

    try {
        const { data, error } = await sb.functions.invoke(PLAGIARISM_FUNCTION, {
            body: {
                text,
                title: String(options.title || '').slice(0, 200),
                files: fileInfo,
                images: preparedImages.map(item => ({ name: item.name, type: 'image/jpeg', data: item.data }))
            }
        });
        if (error || !data || data.error) throw error || new Error(data?.error || 'Unavailable');

        const matches = (Array.isArray(data.matches) ? data.matches : [])
            .slice(0, 5)
            .map(match => ({
                title: String(match?.title || '').slice(0, 160),
                url: plagiarismSafeUrl(match?.url),
                evidence: String(match?.evidence || '').slice(0, 300),
                similarity: String(match?.similarity || '').slice(0, 80)
            }))
            .filter(match => match.url);

        const result = {
            checked: true,
            pictureChecked: data.imageChecked === true,
            risk: ['low', 'medium', 'high'].includes(data.risk) ? data.risk : 'medium',
            score: Number.isFinite(Number(data.score)) ? Math.max(0, Math.min(100, Math.round(Number(data.score)))) : null,
            summary: String(data.summary || '').slice(0, 400),
            matches
        };
        // The picture itself decides: an exact Lens match, or a page whose
        // picture is visually identical, is a copied file and must be blocked.
        const imageVerdict = await reviewImageMatches(data, preparedImages);
        if (imageVerdict.risk === 'high') {
            result.risk = 'high';
            result.score = 95;
            result.summary = imageVerdict.summary;
            result.matches = imageVerdict.matches;
            result.origin = 'image';
        } else if (imageVerdict.risk === 'medium' && result.risk === 'low') {
            result.risk = 'medium';
            result.score = 45;
            result.summary = `${imageVerdict.summary} ${result.summary}`.slice(0, 400);
            result.origin = 'image';
        }

        console.info(
            `[originality] Result (${data.version || 'unknown version'}): ${result.risk} risk, score ${result.score ?? 'n/a'}, ${result.matches.length} matching page(s), ${imageVerdict.checked ? `${imageVerdict.similarCount} visually similar image(s)` : 'image check not run'}.`,
            result.matches.map(match => match.url)
        );
        // The file itself says it came from the web, even when no page matched.
        if (origin && result.risk === 'low') {
            result.risk = 'medium';
            result.score = 45;
            result.summary = `${origin.reason} ${result.summary}`.slice(0, 400);
            result.origin = 'file';
        }
        cachePlagiarismResult(cacheKey, result);
        return result;
    } catch (err) {
        // Supabase reports every non-2xx answer as the generic message
        // "Edge Function returned a non-2xx status code". Read the real HTTP
        // status and body so the Console shows why (429 quota, 503 missing key,
        // 502 Gemini failure, etc.) instead of hiding it.
        let status = 0;
        let detail = (err && err.message) || String(err);
        try {
            const response = err && (err.context || err.response);
            if (response && typeof response.status === 'number') status = response.status;
            if (response && typeof response.text === 'function') {
                const bodyText = await response.text();
                if (bodyText) {
                    let parsed = bodyText;
                    try {
                        const json = JSON.parse(bodyText);
                        parsed = json.detail || json.error || bodyText;
                    } catch (e) { /* keep raw body */ }
                    detail = `${detail} -> ${String(parsed).slice(0, 300)}`;
                }
            }
        } catch (e) { /* ignore unreadable response body */ }
        console.warn(`Originality check unavailable (status ${status || 'unknown'}) - upload can continue:`, detail);
        if (origin) {
            const r = originalityOriginResult(origin);
            cachePlagiarismResult(cacheKey, r);
            return r;
        }
        const r = { checked: false, unavailable: true, status };
        cachePlagiarismResult(cacheKey, r);
        return r;
    }
}

function plagiarismNeedsReview(result) {
    return !!result?.checked && (result.risk === 'medium' || result.risk === 'high');
}

/* ---------- warning modal ---------- */
function injectSafetyStyles() {
    if (document.getElementById('cfsi-safety-styles')) return;
    const style = document.createElement('style');
    style.id = 'cfsi-safety-styles';
    style.textContent = `
        .safety-overlay {
            position: fixed;
            inset: 0;
            z-index: 1600;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 16px;
            box-sizing: border-box;
            background: rgba(11, 37, 69, 0.65);
            backdrop-filter: blur(5px);
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.2s ease;
            overscroll-behavior: contain;
        }
        .safety-overlay.open {
            opacity: 1;
            pointer-events: auto;
        }
        .safety-card {
            width: 100%;
            max-width: 440px;
            max-height: calc(100vh - 32px);
            display: flex;
            flex-direction: column;
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 18px;
            padding: 26px;
            box-sizing: border-box;
            text-align: center;
            box-shadow: 0 24px 60px rgba(11, 37, 69, 0.35);
            transform: translateY(14px);
            transition: transform 0.25s ease;
            font-family: 'Inter', sans-serif;
        }
        .safety-overlay.open .safety-card {
            transform: translateY(0);
        }
        .safety-icon {
            width: 56px;
            height: 56px;
            margin: 0 auto 14px;
            border-radius: 50%;
            background: #fff1f2;
            border: 1px solid #fecdd3;
            color: #e11d48;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 24px;
        }
        .safety-card h3 {
            margin: 0 0 6px;
            font-family: 'Poppins', sans-serif;
            font-size: 18px;
            color: var(--ink, #0B2545);
        }
        .safety-card > p {
            margin: 0 0 14px;
            font-size: 13px;
            color: var(--text-soft, #475569);
            line-height: 1.5;
        }
        .safety-reasons {
            list-style: none;
            margin: 0 0 12px;
            padding: 0;
            display: flex;
            flex-direction: column;
            gap: 6px;
            text-align: left;
            /* The list scrolls inside the card when the screen is too short. */
            min-height: 0;
            overflow-y: auto;
            overscroll-behavior: contain;
            scrollbar-width: thin;
        }
        .safety-reasons li {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            background: #fff1f2;
            border: 1px solid #fecdd3;
            color: #9f1239;
            border-radius: 8px;
            padding: 8px 12px;
            font-size: 12.5px;
            font-weight: 600;
            line-height: 1.4;
        }
        .safety-note {
            margin: 0 0 16px;
            font-size: 11.5px;
            color: var(--text-muted, #64748b);
        }
        .safety-btn {
            width: 100%;
            padding: 11px 18px;
            border: none;
            border-radius: 10px;
            background: #e11d48;
            color: #ffffff;
            font-family: 'Poppins', sans-serif;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
        }
        .safety-btn:hover {
            background: #be123c;
        }
        .safety-btn:focus-visible {
            outline: 3px solid rgba(225, 29, 72, 0.35);
            outline-offset: 2px;
        }

        /* academic warning variant (amber, blocking) */
        .safety-overlay.academic .safety-icon {
            background: #fffbeb;
            border-color: #fde68a;
            color: #d97706;
        }
        .safety-overlay.academic .safety-reasons li {
            background: #fffbeb;
            border-color: #fde68a;
            color: #92400e;
        }
        .safety-overlay.academic .safety-btn {
            background: #d97706;
        }
        .safety-overlay.academic .safety-btn:hover {
            background: #b45309;
        }
        .safety-overlay.academic .safety-btn:focus-visible {
            outline-color: rgba(217, 119, 6, 0.35);
        }
        .safety-btn.secondary {
            background: var(--surface-3, #f1f5f9);
            color: var(--text-soft, #334155);
            border: 1px solid var(--border-strong, #cbd5e1);
        }
        .safety-btn.secondary:hover {
            background: var(--border, #e2e8f0);
        }
        .safety-actions {
            display: flex;
            gap: 10px;
        }

        /* dark mode modal adjustments */
        html[data-mode="dark"] .safety-card {
            background: #111827;
            border-color: #334155;
            box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
        }
        html[data-mode="dark"] .safety-card h3 {
            color: #f8fafc;
        }
        html[data-mode="dark"] .safety-card > p,
        html[data-mode="dark"] .safety-note {
            color: #cbd5e1;
        }
        html[data-mode="dark"] .safety-icon {
            background: rgba(225, 29, 72, 0.16);
            border-color: rgba(244, 63, 94, 0.4);
            color: #fb7185;
        }
        html[data-mode="dark"] .safety-reasons li {
            background: rgba(225, 29, 72, 0.14);
            border-color: rgba(244, 63, 94, 0.35);
            color: #fecdd3;
        }
        html[data-mode="dark"] .safety-overlay.academic .safety-icon {
            background: rgba(217, 119, 6, 0.16);
            border-color: rgba(245, 158, 11, 0.4);
            color: #fbbf24;
        }
        html[data-mode="dark"] .safety-overlay.academic .safety-reasons li {
            background: rgba(217, 119, 6, 0.14);
            border-color: rgba(245, 158, 11, 0.35);
            color: #fde68a;
        }

        /* originality / school-connection warning variant (blue, reviewable) */
        .safety-overlay.integrity .safety-icon {
            background: #eff6ff;
            border-color: #bfdbfe;
            color: #1d4ed8;
        }
        .safety-overlay.integrity .safety-reasons li {
            background: #eff6ff;
            border-color: #bfdbfe;
            color: #1e3a8a;
        }
        .safety-overlay.integrity .safety-btn {
            background: #1d4ed8;
        }
        .safety-overlay.integrity .safety-btn:hover {
            background: #1e40af;
        }
        .safety-overlay.integrity .safety-btn:focus-visible {
            outline-color: rgba(29, 78, 216, 0.35);
        }
        .integrity-risk {
            margin: 0 0 12px;
            padding: 9px 12px;
            border-radius: 9px;
            background: #eff6ff;
            border: 1px solid #bfdbfe;
            color: #1e3a8a;
            font-size: 12px;
            font-weight: 700;
            line-height: 1.4;
        }
        .integrity-risk.high {
            background: #fff1f2;
            border-color: #fecdd3;
            color: #9f1239;
        }
        .integrity-risk.medium {
            background: #fffbeb;
            border-color: #fde68a;
            color: #92400e;
        }
        .plagiarism-matches li {
            display: block;
        }
        .plagiarism-matches a {
            display: block;
            margin-top: 3px;
            color: inherit;
            font-weight: 600;
            overflow-wrap: anywhere;
            text-decoration: underline;
        }
        .plagiarism-matches small {
            display: block;
            margin-top: 3px;
            font-weight: 500;
            line-height: 1.35;
            opacity: 0.9;
        }

        /* ---------- originality / plagiarism dialog ---------- */
        .safety-overlay.integrity .safety-card {
            max-width: 480px;
            padding: 0 0 22px;
            text-align: left;
            overflow: hidden;
            border-radius: 20px;
        }
        .safety-overlay.integrity .safety-card::before {
            content: "";
            display: block;
            height: 5px;
            background: linear-gradient(90deg, #1d4ed8, #60a5fa, #1d4ed8);
            background-size: 200% 100%;
            animation: integrityStripe 6s linear infinite;
        }
        @keyframes integrityStripe {
            to { background-position: 200% 0; }
        }
        .safety-overlay.integrity.risk-high .safety-card::before {
            background-image: linear-gradient(90deg, #e11d48, #fb7185, #e11d48);
        }
        .safety-overlay.integrity .safety-icon {
            width: 60px;
            height: 60px;
            margin: 20px auto 10px;
            background: linear-gradient(140deg, #eff6ff, #dbeafe);
            border-color: #bfdbfe;
            box-shadow: 0 8px 20px rgba(29, 78, 216, 0.18);
        }
        .safety-overlay.integrity.risk-high .safety-icon {
            background: linear-gradient(140deg, #fff1f2, #ffe4e6);
            border-color: #fecdd3;
            color: #e11d48;
            box-shadow: 0 8px 20px rgba(225, 29, 72, 0.18);
        }
        .safety-overlay.integrity .safety-card h3,
        .safety-overlay.integrity .safety-subtitle,
        .safety-overlay.integrity .integrity-risk,
        .safety-overlay.integrity .plagiarism-matches,
        .safety-overlay.integrity .safety-note,
        .safety-overlay.integrity .safety-actions {
            margin-left: 24px;
            margin-right: 24px;
        }
        .safety-overlay.integrity .safety-card h3 {
            text-align: center;
            font-size: 19px;
            letter-spacing: -0.01em;
        }
        .safety-overlay.integrity .safety-subtitle {
            text-align: center;
            margin-bottom: 14px;
        }
        .safety-overlay.integrity .integrity-risk {
            border-radius: 12px;
            padding: 10px 14px;
            font-size: 11.5px;
            letter-spacing: 0.04em;
            text-transform: uppercase;
        }
        .safety-overlay.integrity .plagiarism-matches {
            gap: 8px;
            margin-bottom: 14px;
            /* Long match lists scroll; the title and the buttons stay visible. */
            min-height: 0;
            overflow-y: auto;
            overscroll-behavior: contain;
            scrollbar-width: thin;
            padding-right: 4px;
        }
        .safety-overlay.integrity .plagiarism-matches::-webkit-scrollbar,
        .safety-reasons::-webkit-scrollbar {
            width: 6px;
        }
        .safety-overlay.integrity .plagiarism-matches::-webkit-scrollbar-thumb,
        .safety-reasons::-webkit-scrollbar-thumb {
            background: rgba(100, 116, 139, 0.45);
            border-radius: 999px;
        }
        .safety-overlay.integrity .plagiarism-matches li {
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            border-left: 3px solid #93c5fd;
            border-radius: 12px;
            padding: 11px 13px;
            color: var(--ink, #0B2545);
            font-size: 12.5px;
            font-weight: 600;
            transition: transform 0.15s ease, box-shadow 0.15s ease;
        }
        .safety-overlay.integrity .plagiarism-matches li:hover {
            transform: translateY(-1px);
            box-shadow: 0 6px 16px rgba(11, 37, 69, 0.1);
        }
        .safety-overlay.integrity .plagiarism-matches a {
            color: var(--brand, #0c5cbe);
            font-size: 11.5px;
            font-weight: 500;
            text-decoration: none;
        }
        .safety-overlay.integrity .plagiarism-matches a:hover {
            text-decoration: underline;
        }
        .safety-overlay.integrity .safety-actions {
            margin-top: 4px;
        }
        .safety-overlay.integrity .safety-btn {
            background: linear-gradient(135deg, #1d4ed8, #2563eb);
            box-shadow: 0 6px 16px rgba(29, 78, 216, 0.25);
            transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
        }
        .safety-overlay.integrity .safety-btn:hover {
            background-image: linear-gradient(135deg, #1d4ed8, #2563eb) !important;
            filter: brightness(1.07);
            box-shadow: 0 8px 20px rgba(29, 78, 216, 0.32);
        }
        .safety-overlay.integrity .safety-btn:active {
            transform: scale(0.97);
        }
        .safety-overlay.integrity .safety-btn.secondary {
            background: var(--surface-3, #f1f5f9);
            color: var(--text-soft, #334155);
            box-shadow: none;
        }
        .safety-overlay.integrity .safety-btn.secondary:hover {
            background-image: none !important;
            background: var(--border, #e2e8f0);
            color: var(--text-soft, #334155);
        }
        .safety-overlay.integrity.risk-high .safety-btn:not(.secondary) {
            background: linear-gradient(135deg, #e11d48, #f43f5e);
            box-shadow: 0 6px 16px rgba(225, 29, 72, 0.25);
        }
        .safety-overlay.integrity.risk-high .safety-btn:not(.secondary):hover {
            background-image: linear-gradient(135deg, #e11d48, #f43f5e) !important;
            box-shadow: 0 8px 20px rgba(225, 29, 72, 0.32);
        }
        /* A blocking dialog has no continue button, so its cancel button is the
           red primary action ("Choose Another File"). */
        .safety-overlay.integrity.blocking .safety-btn.secondary {
            background: linear-gradient(135deg, #e11d48, #f43f5e);
            color: #ffffff;
            box-shadow: 0 6px 16px rgba(225, 29, 72, 0.25);
        }
        .safety-overlay.integrity.blocking .safety-btn.secondary:hover {
            background-image: linear-gradient(135deg, #e11d48, #f43f5e) !important;
            box-shadow: 0 8px 20px rgba(225, 29, 72, 0.32);
        }
        .safety-overlay.integrity.risk-high .plagiarism-matches li {
            border-left-color: #fb7185;
        }
        html[data-mode="dark"] .safety-overlay.integrity .plagiarism-matches li {
            background: rgba(29, 78, 216, 0.12);
            border-color: rgba(59, 130, 246, 0.3);
            border-left-color: #60a5fa;
            color: #e2e8f0;
        }
        html[data-mode="dark"] .safety-overlay.integrity.risk-high .plagiarism-matches li {
            background: rgba(225, 29, 72, 0.12);
            border-color: rgba(244, 63, 94, 0.3);
            border-left-color: #fb7185;
        }
        html[data-mode="dark"] .safety-overlay.integrity .safety-btn.secondary {
            background: rgba(51, 65, 85, 0.6);
            color: #cbd5e1;
        }
        html[data-mode="dark"] .safety-overlay.integrity .safety-icon {
            background: rgba(29, 78, 216, 0.18);
            border-color: rgba(59, 130, 246, 0.4);
            color: #93c5fd;
        }
        html[data-mode="dark"] .safety-overlay.integrity .safety-reasons li,
        html[data-mode="dark"] .integrity-risk {
            background: rgba(29, 78, 216, 0.14);
            border-color: rgba(59, 130, 246, 0.35);
            color: #bfdbfe;
        }

        @media (max-width: 480px) {
            .safety-actions { flex-direction: column-reverse; }
        }

        /* ---------- small screens / phones ---------- */
        @media (max-width: 560px) {
            .safety-overlay {
                padding: 12px;
                align-items: flex-start;
                overflow-y: auto;
            }
            .safety-card {
                max-width: 100%;
                max-height: calc(100vh - 24px);
                overflow-y: auto;
                padding: 22px 18px;
                border-radius: 16px;
            }
            .safety-icon {
                width: 50px;
                height: 50px;
                margin-bottom: 10px;
                font-size: 21px;
            }
            .safety-card h3 { font-size: 17px; }
            .safety-card > p { font-size: 12.5px; }
            .safety-reasons li { font-size: 12px; padding: 9px 11px; }

            /* originality dialog */
            .safety-overlay.integrity .safety-card {
                padding: 0 0 18px;
                border-radius: 16px;
            }
            .safety-overlay.integrity .safety-icon {
                width: 52px;
                height: 52px;
                margin: 16px auto 8px;
            }
            .safety-overlay.integrity .safety-card h3,
            .safety-overlay.integrity .safety-subtitle,
            .safety-overlay.integrity .integrity-risk,
            .safety-overlay.integrity .plagiarism-matches,
            .safety-overlay.integrity .safety-note,
            .safety-overlay.integrity .safety-actions {
                margin-left: 16px;
                margin-right: 16px;
            }
            .safety-overlay.integrity .safety-card h3 { font-size: 17px; }
            .safety-overlay.integrity .integrity-risk {
                font-size: 10.5px;
                padding: 9px 11px;
            }
            .safety-overlay.integrity .plagiarism-matches li {
                padding: 10px 11px;
                font-size: 12px;
            }
            .safety-overlay.integrity .plagiarism-matches a { font-size: 11px; }
            .safety-overlay.integrity .safety-actions {
                flex-direction: column-reverse;
                gap: 8px;
            }
            .safety-overlay.integrity .safety-btn {
                width: 100%;
                padding: 12px 16px;
            }
        }

        /* Short screens (phone in landscape): keep the dialog scrollable. */
        @media (max-height: 520px) {
            .safety-overlay {
                align-items: flex-start;
                overflow-y: auto;
            }
            .safety-card {
                max-height: calc(100vh - 20px);
                overflow-y: auto;
            }
        }

        /* Motion is off for users who ask for less animation. */
        @media (prefers-reduced-motion: reduce) {
            .safety-overlay,
            .safety-card,
            .safety-overlay.integrity .safety-card::before {
                animation: none;
                transition: none;
            }
        }
    `;
    document.head.appendChild(style);
}

function getSafetyModal() {
    if (__safetyModal) return __safetyModal;

    injectSafetyStyles();

    const overlay = document.createElement('div');
    overlay.className = 'safety-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'safetyTitle');
    overlay.innerHTML = `
        <div class="safety-card">
            <div class="safety-icon"><i class="fa-solid fa-shield-halved"></i></div>
            <h3 id="safetyTitle">Blocked by Safety Check</h3>
            <p class="safety-subtitle">This submission may contain content that is not allowed on the CFSI portfolio:</p>
            <ul class="safety-reasons"></ul>
            <p class="safety-note">Nothing was saved or uploaded. Please revise and try again.</p>
            <button type="button" class="safety-btn">Revise &amp; Try Again</button>
        </div>
    `;

    document.body.appendChild(overlay);
    __safetyModal = overlay;
    return overlay;
}

function showSafetyWarning(reasons, options = {}) {
    const overlay = getSafetyModal();
    const isTextOnly = options.mode === 'text';

    overlay.querySelector('#safetyTitle').textContent =
        options.title || (isTextOnly ? 'Text blocked by Safety Check' : 'Upload blocked by Safety Check');
    overlay.querySelector('.safety-subtitle').textContent =
        options.subtitle || (isTextOnly
            ? 'This text contains words or links that are not allowed on the CFSI portfolio:'
            : 'This submission may contain content that is not allowed on the CFSI portfolio:');
    overlay.querySelector('.safety-note').textContent =
        options.note || (isTextOnly
            ? 'Nothing was saved. Please remove inappropriate words or links and try again.'
            : 'Nothing was uploaded. Please revise your text or choose a different file.');
    overlay.querySelector('.safety-btn').textContent =
        options.buttonLabel || (isTextOnly ? 'Edit Text' : 'Revise Submission');

    const list = overlay.querySelector('.safety-reasons');
    list.innerHTML = '';

    (reasons && reasons.length ? reasons : ['Potentially inappropriate content']).forEach(reason => {
        const li = document.createElement('li');
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-circle-exclamation';
        const text = document.createElement('span');
        text.textContent = reason;
        li.append(icon, text);
        list.appendChild(li);
    });

    return new Promise(resolve => {
        const close = () => {
            overlay.classList.remove('open');
            overlay.querySelector('.safety-btn').removeEventListener('click', close);
            document.removeEventListener('keydown', onKey);
            resolve();
        };
        const onKey = event => {
            if (event.key === 'Escape') close();
        };

        overlay.querySelector('.safety-btn').addEventListener('click', close);
        document.addEventListener('keydown', onKey);
        overlay.classList.add('open');
        overlay.querySelector('.safety-btn').focus();
    });
}

function getAcademicModal() {
    if (__academicModal) return __academicModal;

    injectSafetyStyles();

    const overlay = document.createElement('div');
    overlay.className = 'safety-overlay academic';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'academicTitle');
    overlay.innerHTML = `
        <div class="safety-card">
            <div class="safety-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
            <h3 id="academicTitle">Academic Standards Check</h3>
            <p class="safety-subtitle">This looks like a joke, meme, or unrelated entry rather than schoolwork:</p>
            <ul class="safety-reasons"></ul>
            <p class="safety-note">Nothing was saved or uploaded. Please use real, respectful academic details.</p>
            <button type="button" class="safety-btn" data-choice="cancel">Revise Entry</button>
        </div>
    `;

    document.body.appendChild(overlay);
    __academicModal = overlay;
    return overlay;
}

/**
 * Blocking warning for non-academic / troll / joke submissions.
 * Always resolves false: the caller must not save or upload.
 */
function showAcademicWarning(reason, options = {}) {
    const overlay = getAcademicModal();
    const isTextOnly = options.mode === 'text';

    overlay.querySelector('#academicTitle').textContent =
        options.title || (isTextOnly ? 'Please keep entries academic' : 'This submission cannot be posted');
    overlay.querySelector('.safety-subtitle').textContent =
        options.subtitle || 'This looks like a joke, meme, or casual post rather than a schoolwork entry:';
    overlay.querySelector('.safety-note').textContent =
        options.note || (isTextOnly
            ? 'Nothing was saved. Please write genuine, school-appropriate text.'
            : 'Nothing was uploaded. Please write a real schoolwork description or choose an academic file.');
    overlay.querySelector('.safety-btn').textContent =
        options.buttonLabel || (isTextOnly ? 'Edit Text' : 'Revise Entry');

    const list = overlay.querySelector('.safety-reasons');
    list.innerHTML = '';

    if (reason) {
        const li = document.createElement('li');
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-circle-info';
        const text = document.createElement('span');
        text.textContent = reason;
        li.append(icon, text);
        list.appendChild(li);
        list.style.display = '';
    } else {
        list.style.display = 'none';
    }

    return new Promise(resolve => {
        function finish() {
            overlay.classList.remove('open');
            overlay.querySelectorAll('.safety-btn').forEach(btn => btn.removeEventListener('click', finish));
            document.removeEventListener('keydown', onKey);
            overlay.removeEventListener('click', onBackdrop);
            resolve(false);
        }
        function onKey(event) {
            if (event.key === 'Escape') finish();
        }
        function onBackdrop(event) {
            if (event.target === overlay) finish();
        }

        overlay.querySelectorAll('.safety-btn').forEach(btn => btn.addEventListener('click', finish));
        document.addEventListener('keydown', onKey);
        overlay.addEventListener('click', onBackdrop);
        overlay.classList.add('open');
        overlay.querySelector('.safety-btn').focus();
    });
}

function getIntegrityModal() {
    if (__integrityModal) return __integrityModal;

    injectSafetyStyles();

    const overlay = document.createElement('div');
    overlay.className = 'safety-overlay integrity';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'integrityTitle');
    overlay.innerHTML = `
        <div class="safety-card">
            <div class="safety-icon"><i class="fa-solid fa-magnifying-glass-chart"></i></div>
            <h3 id="integrityTitle">Originality Check</h3>
            <p class="safety-subtitle"></p>
            <div class="integrity-risk" role="status"></div>
            <ul class="safety-reasons plagiarism-matches"></ul>
            <p class="safety-note"></p>
            <div class="safety-actions">
                <button type="button" class="safety-btn secondary" data-choice="cancel">Review &amp; Revise</button>
                <button type="button" class="safety-btn" data-choice="continue">Continue</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
    __integrityModal = overlay;
    return overlay;
}

function appendIntegrityReason(list, reason) {
    const li = document.createElement('li');
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-circle-info';

    if (typeof reason === 'string') {
        const text = document.createElement('span');
        text.textContent = reason;
        li.append(icon, text);
        list.appendChild(li);
        return;
    }

    const title = document.createElement('span');
    title.textContent = reason.title || 'Possible matching source';
    li.append(icon, title);

    const url = plagiarismSafeUrl(reason.url);
    if (url) {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = url;
        li.appendChild(link);
    }

    if (reason.evidence || reason.similarity) {
        const detail = document.createElement('small');
        detail.textContent = [reason.similarity, reason.evidence].filter(Boolean).join(' — ');
        li.appendChild(detail);
    }

    list.appendChild(li);
}

function showIntegrityDialog(options = {}) {
    const overlay = getIntegrityModal();
    const risk = ['medium', 'high'].includes(options.riskClass) ? options.riskClass : '';
    overlay.classList.toggle('risk-high', risk === 'high');
    overlay.classList.toggle('blocking', !!options.blocking);

    overlay.querySelector('#integrityTitle').textContent = options.title || 'Academic Integrity Check';
    overlay.querySelector('.safety-subtitle').textContent = options.subtitle || '';

    const riskBox = overlay.querySelector('.integrity-risk');
    riskBox.className = 'integrity-risk' + (risk ? ' ' + risk : '');
    riskBox.textContent = options.riskText || '';
    riskBox.hidden = !options.riskText;

    const list = overlay.querySelector('.plagiarism-matches');
    list.innerHTML = '';
    (Array.isArray(options.reasons) ? options.reasons : []).slice(0, 6).forEach(reason => {
        appendIntegrityReason(list, reason);
    });
    list.hidden = list.children.length === 0;

    overlay.querySelector('.safety-note').textContent = options.note || '';
    overlay.querySelector('[data-choice="cancel"]').textContent = options.cancelLabel || 'Review & Revise';

    const continueBtn = overlay.querySelector('[data-choice="continue"]');
    continueBtn.textContent = options.continueLabel || 'Continue';
    // A blocking dialog (a file that is already on the internet) offers no
    // "continue anyway" choice: the student must choose another file.
    continueBtn.hidden = !!options.blocking;
    continueBtn.style.display = options.blocking ? 'none' : '';

    return new Promise(resolve => {
        let settled = false;

        function finish(value) {
            if (settled) return;
            settled = true;
            overlay.classList.remove('open');
            overlay.querySelectorAll('.safety-btn').forEach(btn => btn.removeEventListener('click', onClick));
            document.removeEventListener('keydown', onKey);
            overlay.removeEventListener('click', onBackdrop);
            resolve(value);
        }

        function onClick(event) {
            finish(event.currentTarget.dataset.choice === 'continue');
        }

        function onKey(event) {
            if (event.key === 'Escape') finish(false);
        }

        function onBackdrop(event) {
            if (event.target === overlay) finish(false);
        }

        overlay.querySelectorAll('.safety-btn').forEach(btn => btn.addEventListener('click', onClick));
        document.addEventListener('keydown', onKey);
        overlay.addEventListener('click', onBackdrop);
        overlay.classList.add('open');
        overlay.querySelector('[data-choice="cancel"]').focus();
    });
}

/**
 * Shows the files that already exist on the internet. A high-risk match is
 * blocking: it resolves false and offers no "continue anyway" button, because
 * uploading a copy is plagiarism. A medium match can still be confirmed as the
 * student's own work.
 */
function showPlagiarismWarning(result) {
    const high = result?.risk === 'high';
    const risk = high ? 'high' : 'medium';
    const scoreText = Number.isFinite(result?.score) ? ` (${result.score}% similarity signal)` : '';
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    const reasons = matches.length
        ? matches
        : [result?.summary || 'A possible text similarity was found, but no source link was returned.'];

    return showIntegrityDialog({
        title: high ? 'Choose Another File' : 'Originality Check',
        subtitle: high
            ? 'This file already exists on the internet. Uploading it as your own project is plagiarism, so it was not saved.'
            : 'A web search found wording that may overlap with material already online. This is a warning, not a verdict.',
        riskText: `${high ? 'Copied file' : 'Web similarity risk'}: ${risk.toUpperCase()}${scoreText}`,
        riskClass: risk,
        reasons,
        note: high
            ? 'Nothing has been uploaded. Choose a file you made yourself, or ask your teacher about permission and citation before using someone else\'s work.'
            : 'Nothing has been uploaded. Cite every source and rewrite copied passages in your own words. Automated web checks cannot prove plagiarism or find every source.',
        cancelLabel: high ? 'Choose Another File' : 'Review & Revise',
        continueLabel: 'This is my original work',
        blocking: high
    });
}

/**
 * True when a picture was uploaded but the web comparison did not happen, so the
 * student must be told instead of being quietly allowed through.
 */
function plagiarismPictureUnchecked(result) {
    return !!result && result.pictureRequested === true && result.pictureChecked !== true;
}

/**
 * Shown when a picture was chosen but could not be compared with the internet.
 * It blocks the upload so an unchecked copied photo cannot slip through.
 */
function showUncheckedPictureWarning(result) {
    const why = result?.skipped
        ? 'The originality check was skipped because there was not enough to check.'
        : result?.unavailable
            ? 'The picture checker could not be reached, or its free monthly credits are used up.'
            : 'The picture could not be prepared for the web check. Use a JPG, PNG or WebP under 25 MB.';
    return showIntegrityDialog({
        title: 'Picture Was Not Checked',
        subtitle: 'This picture was NOT compared with the internet, so nothing was uploaded. A copied photo must not slip through.',
        riskText: 'Picture check did not run: NOT CHECKED',
        riskClass: 'medium',
        reasons: [why],
        note: 'Nothing has been uploaded. Try again in a moment. If this keeps happening, tell your teacher that the picture checker needs attention.',
        cancelLabel: 'Choose Another File',
        continueLabel: 'Continue without the check',
        blocking: true
    });
}

/**
 * Warns when the student's profile is missing the school details that make a
 * portfolio work traceable to a class. Resolves true to continue anyway.
 */
function showSchoolConnectionWarning(missingFields) {
    const fields = (Array.isArray(missingFields) ? missingFields : []).filter(Boolean);

    return showIntegrityDialog({
        title: 'School Connection Check',
        subtitle: 'Your student account is not fully connected to a grade level, strand, or section.',
        riskText: 'School connection incomplete',
        riskClass: 'medium',
        reasons: fields.map(field => `Missing ${field} on your student profile.`),
        note: 'Works without school details are harder for teachers to verify. Update your profile in My Portfolio before publishing, or continue only if your details are already correct.',
        cancelLabel: 'Cancel & Update Profile',
        continueLabel: 'Continue anyway'
    });
}
