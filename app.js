
import { createClient } from
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// ==========================================
// WIYANE - SUPABASE CONFIGURATION
// ==========================================

const SUPABASE_URL =
  'https://eslmifxbpoazfsivlabl.supabase.co';

const SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_isLKTlklAKEZNRerEF9Rqg_cf9oeHlv';

const CONFIGURED =
  SUPABASE_URL.startsWith('https://') &&
  SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_');

const supabase = CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

console.log('Wiyane Supabase configured:', CONFIGURED);

// ==========================================
// GLOBAL VARIABLES
// ==========================================

const $ = (id) => document.getElementById(id);

const state = {
  user: null,
  isAdmin: false,
  songs: [],
  liked: new Set(),
  playlists: [],
  current: null,
  queue: [],
  queueIndex: -1,
  authMode: 'signin',
  pendingPlaylistSong: null,
  view: 'home',
  genre: null,
  customList: null,
  adminStats: {}
};

const audio = $('audioPlayer');
let toastTimer;

// ==========================================
// GENERAL FUNCTIONS
// ==========================================

function notify(message, error = false) {
  const el = $('toast');
  if (!el) return;

  el.textContent = message;
  el.style.background = error ? '#ffdce2' : '#e8ddff';
  el.style.color = '#21172e';
  el.classList.add('show');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

function message(id, text, error = false) {
  const el = $(id);
  if (!el) return;

  el.textContent = text;
  el.classList.toggle('error', error);
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '0:00';

  return `${Math.floor(seconds / 60)}:${String(
    Math.floor(seconds % 60)
  ).padStart(2, '0')}`;
}

function placeholderArt(seed = '♫') {
  return `data:image/svg+xml,${encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <defs>
        <linearGradient id="g" x2="1" y2="1">
          <stop stop-color="#59447d"/>
          <stop offset="1" stop-color="#bd71ae"/>
        </linearGradient>
      </defs>
      <rect width="160" height="160" rx="18" fill="url(#g)"/>
      <circle cx="80" cy="80" r="48" fill="none"
        stroke="#ffffff44" stroke-width="2"/>
      <text x="80" y="98" font-size="58"
        text-anchor="middle" fill="#fff">${seed}</text>
    </svg>
  `)}`;
}

function artUrl(song) {
  return song.artwork_url || placeholderArt();
}

function requireConfig() {
  if (!CONFIGURED || !supabase) {
    notify('Connect your Supabase project first. Check SETUP.md.', true);
    return false;
  }

  return true;
}

function showModal(id) {
  $(id)?.classList.remove('hidden');
}

function closeModal(id) {
  $(id)?.classList.add('hidden');
}

// ==========================================
// AUTHENTICATION
// ==========================================

function setAuthUI() {
  const signed = !!state.user;

  const name =
    state.user?.email?.split('@')[0] || 'Guest';

  $('accountName').textContent =
    signed ? name : 'Guest listener';

  $('accountStatus').textContent =
    signed
      ? (state.isAdmin ? 'Administrator' : 'Signed in')
      : 'Not signed in';

  $('avatar').textContent = name[0].toUpperCase();
  $('topAvatar').textContent = name[0].toUpperCase();

  $('topAccountName').textContent =
    signed ? name : 'Guest';

  $('authButton').textContent = '⇥';

  $('authButton').title =
    signed ? 'Sign out' : 'Sign in';

  $('topAuthButton').textContent =
    signed ? 'Sign out' : 'Sign in';

  $('openAdmin').classList.toggle('active', false);

  $('adminLocked').classList.toggle(
    'hidden',
    state.isAdmin
  );

  $('adminTools').classList.toggle(
    'hidden',
    !state.isAdmin
  );
}

async function refreshSession() {
  if (!requireConfig()) return;

  const {
    data: { session },
    error
  } = await supabase.auth.getSession();

  if (error) {
    console.error('Session error:', error);
    return;
  }

  state.user = session?.user || null;

  state.isAdmin =
    state.user?.app_metadata?.role === 'admin';

  setAuthUI();

  if (state.user) {
    await Promise.all([
      loadLikes(),
      loadPlaylists()
    ]);
  } else {
    state.liked.clear();
    state.playlists = [];
  }

  renderAll();
}

// ==========================================
// LOAD MUSIC
// ==========================================

async function loadSongs() {
  if (!requireConfig()) {
    $('trendingList').innerHTML =
      '<div class="empty-state">Connect Supabase to load your music. Check SETUP.md.</div>';
    return;
  }

  const { data, error } = await supabase
    .from('songs')
    .select('*')
    .eq('published', true)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Song loading error:', error);
    notify(`Could not load songs: ${error.message}`, true);
    return;
  }

  state.songs = data || [];

  renderAll();

  if (state.isAdmin) {
    await loadAdminStats();
  }
}

async function loadLikes() {
  if (!state.user) return;

  const { data, error } = await supabase
    .from('song_likes')
    .select('song_id')
    .eq('user_id', state.user.id);

  if (error) {
    console.error('Likes loading error:', error);
    return;
  }

  state.liked = new Set(
    (data || []).map(item => item.song_id)
  );
}

async function loadPlaylists() {
  if (!state.user) {
    state.playlists = [];
    renderPlaylists();
    return;
  }

  const { data, error } = await supabase
    .from('playlists')
    .select(`
      id,
      name,
      description,
      created_at,
      playlist_songs(song_id)
    `)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Playlist loading error:', error);
    notify('Could not load playlists.', true);
    return;
  }

  state.playlists = data || [];

  renderPlaylists();
}

// ==========================================
// MUSIC DISPLAY
// ==========================================

function visibleSongs() {
  let list = [...state.songs];

  if (state.genre) {
    list = list.filter(s => s.genre === state.genre);
  }

  const q = $('searchInput').value.trim().toLowerCase();

  if (q) {
    list = list.filter(s =>
      `${s.title} ${s.artist} ${s.genre}`
        .toLowerCase()
        .includes(q)
    );
  }

  return list;
}

function songRow(song, index, showNumber = true) {
  const liked = state.liked.has(song.id);

  return `
    <div class="track-row">

      <span class="track-number">
        ${showNumber
          ? String(index + 1).padStart(2, '0')
          : '♫'}
      </span>

      <img
        class="track-cover"
        src="${escapeHtml(artUrl(song))}"
        alt="Album artwork"
        onerror="this.src='${placeholderArt()}'"
      >

      <div class="track-info">
        <strong>${escapeHtml(song.title)}</strong>
        <small>${escapeHtml(song.artist)}</small>
      </div>

      <span class="track-genre">
        ${escapeHtml(song.genre || 'Unknown')}
      </span>

      <span class="track-views">
        ${Number(song.views || 0).toLocaleString()} plays
      </span>

      <div class="track-actions">

        <button
          class="play-small"
          data-play="${song.id}"
          title="Play"
        >▶</button>

        <button
          data-like="${song.id}"
          class="${liked ? 'player-like liked' : ''}"
          title="Like"
        >${liked ? '♥' : '♡'}</button>

        <button
          data-add="${song.id}"
          title="Add to playlist"
        >＋</button>

      </div>
    </div>
  `;
}

function renderList(targetId, list) {
  const target = $(targetId);
  if (!target) return;

  target.innerHTML = list.length
    ? list.map((song, index) =>
        songRow(song, index)
      ).join('')
    : '<div class="empty-state">No songs found yet. Try another search or check back soon.</div>';
}

function renderAll() {
  renderList(
    'trendingList',
    [...state.songs]
      .sort((a, b) => (b.views || 0) - (a.views || 0))
      .slice(0, 6)
  );

  const featured =
    state.songs.find(s => s.is_featured) ||
    state.songs[0];

  if (featured) {
    $('featuredTitle').textContent = featured.title;
    $('featuredArtist').textContent = featured.artist;
    $('featuredGenre').textContent = featured.genre;
    $('featuredViews').textContent =
      `${Number(featured.views || 0).toLocaleString()} plays`;

    $('featuredCard').querySelector('.featured-cover').outerHTML = `
      <img
        class="featured-cover"
        src="${escapeHtml(artUrl(featured))}"
        alt="Album artwork"
      >
    `;

    $('featuredPlay').dataset.play = featured.id;
    $('featuredLike').dataset.like = featured.id;

    $('featuredLike').textContent =
      state.liked.has(featured.id) ? '♥' : '♡';

  } else {
    $('featuredTitle').textContent =
      'Your next favourite is waiting';

    $('featuredArtist').textContent =
      'New music will appear here';

    $('featuredGenre').textContent = 'Discover';
    $('featuredViews').textContent = '0 plays';

    $('featuredCard').querySelector('.featured-cover').outerHTML =
      '<div class="featured-cover placeholder-cover">♫</div>';

    delete $('featuredPlay').dataset.play;
    delete $('featuredLike').dataset.like;
  }

  renderList(
    'allMusicList',
    visibleSongs()
  );

  renderList(
    'likedList',
    state.songs.filter(s => state.liked.has(s.id))
  );

  renderPlaylists();

  if (state.isAdmin) {
    renderAdminSongs();
  }
}

// ==========================================
// PLAYLISTS
// ==========================================

function renderPlaylists() {
  const grid = $('playlistGrid');
  if (!grid) return;

  if (!state.user) {
    grid.innerHTML =
      '<div class="empty-state">Sign in to create and manage your playlists.</div>';
    return;
  }

  if (!state.playlists.length) {
    grid.innerHTML =
      '<div class="empty-state">You have no playlists yet. Create one to start collecting tracks.</div>';
    return;
  }

  grid.innerHTML = state.playlists.map(p => `
    <article
      class="playlist-card"
      data-open-playlist="${p.id}"
    >
      <div class="playlist-card-art">♫</div>

      <h3>${escapeHtml(p.name)}</h3>

      <p>
        ${(p.playlist_songs || []).length} tracks ·
        ${escapeHtml(p.description || 'Your personal collection')}
      </p>
    </article>
  `).join('');
}

async function openAddPlaylist(id) {
  if (!state.user) {
    showModal('authModal');
    return;
  }

  state.pendingPlaylistSong = id;

  await loadPlaylists();

  $('addPlaylistOptions').innerHTML =
    state.playlists.length
      ? state.playlists.map(p => `
          <button
            class="playlist-option"
            data-add-to="${p.id}"
          >${escapeHtml(p.name)}</button>
        `).join('')
      : '<p class="empty-state">Create a playlist first.</p>';

  showModal('addToPlaylistModal');
}

async function addSongToPlaylist(playlistId) {
  if (!state.pendingPlaylistSong) return;

  const { error } = await supabase
    .from('playlist_songs')
    .insert({
      playlist_id: playlistId,
      song_id: state.pendingPlaylistSong
    });

  if (error) {
    message(
      'addPlaylistMessage',
      error.code === '23505'
        ? 'This song is already in that playlist.'
        : error.message,
      true
    );
    return;
  }

  message(
    'addPlaylistMessage',
    'Song added to playlist.'
  );

  await loadPlaylists();
}

// ==========================================
// ADMIN DASHBOARD
// ==========================================

async function loadAdminStats() {
  if (!state.isAdmin) return;

  const { data, error } = await supabase
    .rpc('get_admin_song_stats');

  if (error) {
    console.error(
      'Could not load administrator statistics:',
      error
    );
    return;
  }

  state.adminStats = Object.fromEntries(
    (data || []).map(item => [
      item.song_id,
      item
    ])
  );

  renderAdminSongs();
}

function renderAdminSongs() {
  const target = $('adminTrackList');
  if (!target) return;

  target.innerHTML = state.songs.length
    ? state.songs.map(song => {

        const stats =
          state.adminStats?.[song.id] || {};

        return `
          <div class="admin-track">

            <div>
              <strong>${escapeHtml(song.title)}</strong>
              — ${escapeHtml(song.artist)}

              <p>
                👁 ${Number(song.views || 0)} Views
                &nbsp; ♥ ${Number(stats.like_count || 0)} Likes
                &nbsp; ↓ ${Number(stats.download_count || 0)} Downloads
              </p>
            </div>

            <button data-delete="${song.id}">
              Delete
            </button>

          </div>
        `;
      }).join('')
    : '<p class="empty-state">No published songs yet.</p>';
}

// ==========================================
// NAVIGATION
// ==========================================

function switchView(view) {
  state.view = view;

  document.querySelectorAll('.nav-link[data-view]')
    .forEach(button => {
      button.classList.toggle(
        'active',
        button.dataset.view === view
      );
    });

  [
    'libraryView',
    'playlistsView',
    'allMusicView'
  ].forEach(id => {
    $(id).classList.add('hidden');
  });

  $('hero').classList.toggle('hidden', view !== 'home');
  $('featuredSection').classList.toggle('hidden', view !== 'home');
  $('trendingSection').classList.toggle('hidden', view !== 'home');
  $('genresSection').classList.toggle('hidden', view !== 'home');

  if (view === 'library') {
    $('libraryView').classList.remove('hidden');
  }

  if (view === 'playlists') {
    $('playlistsView').classList.remove('hidden');
  }

  if (view === 'trending') {
    $('allMusicView').classList.remove('hidden');

    if (
      !state.customList &&
      !$('searchInput').value.trim() &&
      !state.genre
    ) {
      $('allMusicTitle').textContent = 'Trending music';
      $('allMusicEyebrow').textContent = 'MOST PLAYED';

      renderList(
        'allMusicList',
        [...state.songs].sort(
          (a, b) => (b.views || 0) - (a.views || 0)
        )
      );

    } else if (state.customList) {
      renderList('allMusicList', state.customList);

    } else {
      renderList('allMusicList', visibleSongs());
    }
  }

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });
}

// ==========================================
// MUSIC PLAYER
// ==========================================

async function playSong(id, queue = state.songs) {
  const song = state.songs.find(s => s.id === id);
  if (!song) return;

  const validQueue = queue.length ? queue : state.songs;

  state.queue = validQueue;

  state.queueIndex = validQueue.findIndex(
    s => s.id === id
  );

  if (state.queueIndex < 0) {
    state.queue = state.songs;
    state.queueIndex = state.queue.findIndex(
      s => s.id === id
    );
  }

  state.current = song;

  audio.src = song.audio_url;

  $('playerTitle').textContent = song.title;
  $('playerArtist').textContent = song.artist;

  $('playerCover').style.backgroundImage =
    `url("${artUrl(song)}")`;

  $('playerCover').textContent = '';

  $('playerLike').textContent =
    state.liked.has(song.id) ? '♥' : '♡';

  $('downloadCurrent').disabled =
    !song.allow_download;

  try {
    await audio.play();

    $('playPause').textContent = 'Ⅱ';

    const { error } = await supabase.rpc(
      'increment_song_view',
      { target_song_id: song.id }
    );

    if (error) {
      console.warn(
        'View count was not updated:',
        error.message
      );
    } else {
      song.views = (song.views || 0) + 1;

      $('featuredViews').textContent =
        `${song.views.toLocaleString()} plays`;

      if (state.isAdmin) {
        await loadAdminStats();
      }
    }

  } catch (error) {
    console.error('Playback error:', error);

    notify(
      'Playback could not start. Check the audio file URL and browser permissions.',
      true
    );
  }
}

function playNext(direction = 1) {
  if (!state.queue.length) return;

  const next =
    (state.queueIndex + direction + state.queue.length)
    % state.queue.length;

  playSong(state.queue[next].id, state.queue);
}

// ==========================================
// LIKES
// ==========================================

async function toggleLike(id) {
  if (!state.user) {
    showModal('authModal');
    return;
  }

  const liked = state.liked.has(id);

  if (liked) {
    const { error } = await supabase
      .from('song_likes')
      .delete()
      .eq('song_id', id)
      .eq('user_id', state.user.id);

    if (error) {
      notify(error.message, true);
      return;
    }

    state.liked.delete(id);

  } else {
    const { error } = await supabase
      .from('song_likes')
      .insert({
        song_id: id,
        user_id: state.user.id
      });

    if (error) {
      notify(error.message, true);
      return;
    }

    state.liked.add(id);
  }

  renderAll();

  if (state.current?.id === id) {
    $('playerLike').textContent =
      state.liked.has(id) ? '♥' : '♡';
  }

  if (state.isAdmin) {
    await loadAdminStats();
  }
}

// ==========================================
// AUTHENTICATION ACTIONS
// ==========================================

async function signOut() {
  if (!requireConfig()) return;

  const { error } = await supabase.auth.signOut();

  if (error) {
    notify(error.message, true);
    return;
  }

  state.user = null;
  state.isAdmin = false;
  state.liked.clear();
  state.playlists = [];
  state.adminStats = {};

  setAuthUI();
  renderAll();

  notify('You have signed out of Wiyane.');
}

function openAuth(mode = 'signin') {
  state.authMode = mode;

  $('authTitle').textContent =
    mode === 'signin'
      ? 'Sign in'
      : 'Create your account';

  $('authIntro').textContent =
    mode === 'signin'
      ? 'Sign in to like songs and manage your playlists.'
      : 'Create a listener account to save your music.';

  $('authSubmit').textContent =
    mode === 'signin'
      ? 'Sign in'
      : 'Create account';

  $('authPassword').autocomplete =
    mode === 'signin'
      ? 'current-password'
      : 'new-password';

  $('switchAuthText').innerHTML =
    mode === 'signin'
      ? 'New to Wiyane? <button id="switchAuth">Create an account</button>'
      : 'Already registered? <button id="switchAuth">Sign in</button>';

  $('authMessage').textContent = '';

  showModal('authModal');
}

// ==========================================
// SONG UPLOAD
// ==========================================

async function uploadSong(event) {
  event.preventDefault();

  if (!state.isAdmin) {
    return message(
      'uploadMessage',
      'Administrator permission required.',
      true
    );
  }

  const audioFile = $('audioFile').files[0];
  const artworkFile = $('artworkFile').files[0];

  if (!audioFile) {
    return message(
      'uploadMessage',
      'Choose an audio file.',
      true
    );
  }

  if (audioFile.size > 50 * 1024 * 1024) {
    return message(
      'uploadMessage',
      'Audio file must be 50 MB or smaller.',
      true
    );
  }

  if (artworkFile && artworkFile.size > 5 * 1024 * 1024) {
    return message(
      'uploadMessage',
      'Artwork must be 5 MB or smaller.',
      true
    );
  }

  const title = $('songTitle').value.trim();
  const artist = $('artistName').value.trim();

  if (!title || !artist) {
    return message(
      'uploadMessage',
      'Enter the song title and artist name.',
      true
    );
  }

  const slug =
    `${Date.now()}-${Math.random().toString(36).substring(2, 12)}`;

  const audioPath =
    `${slug}/${audioFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  let artworkPath = null;
  let audioUploaded = false;
  let artworkUploaded = false;

  $('uploadButton').disabled = true;

  message(
    'uploadMessage',
    'Uploading audio to cloud storage...'
  );

  try {
    const { error: audioError } = await supabase
      .storage
      .from('music-audio')
      .upload(audioPath, audioFile, {
        contentType: audioFile.type || 'audio/mpeg',
        upsert: false
      });

    if (audioError) throw audioError;

    audioUploaded = true;

    const { data: audioPublic } = supabase
      .storage
      .from('music-audio')
      .getPublicUrl(audioPath);

    let artworkUrl = null;

    if (artworkFile) {
      message(
        'uploadMessage',
        'Uploading album artwork...'
      );

      artworkPath =
        `${slug}/${artworkFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

      const { error } = await supabase
        .storage
        .from('music-artwork')
        .upload(artworkPath, artworkFile, {
          contentType: artworkFile.type,
          upsert: false
        });

      if (error) throw error;

      artworkUploaded = true;

      artworkUrl = supabase
        .storage
        .from('music-artwork')
        .getPublicUrl(artworkPath)
        .data.publicUrl;
    }

    message(
      'uploadMessage',
      'Saving track details...'
    );

    const payload = {
      title,
      artist,
      genre: $('songGenre').value,
      release_year: $('releaseYear').value
        ? Number($('releaseYear').value)
        : null,
      audio_url: audioPublic.publicUrl,
      audio_path: audioPath,
      artwork_url: artworkUrl,
      artwork_path: artworkPath,
      is_featured: $('isFeatured').checked,
      allow_download: $('allowDownload').checked,
      published: true,
      uploaded_by: state.user.id
    };

    if (payload.is_featured) {
      const { error: featureError } = await supabase
        .from('songs')
        .update({ is_featured: false })
        .eq('is_featured', true);

      if (featureError) throw featureError;
    }

    const { error } = await supabase
      .from('songs')
      .insert(payload);

    if (error) throw error;

    $('uploadForm').reset();

    message(
      'uploadMessage',
      'Song published successfully.'
    );

    await loadSongs();

    notify('Your track is now live on Wiyane.');

  } catch (error) {
    console.error('Song upload error:', error);

    // Clean up uploaded files if the database save fails.
    if (artworkUploaded && artworkPath) {
      await supabase.storage
        .from('music-artwork')
        .remove([artworkPath]);
    }

    if (audioUploaded) {
      await supabase.storage
        .from('music-audio')
        .remove([audioPath]);
    }

    message(
      'uploadMessage',
      error.message || 'Upload failed. Check storage policies and try again.',
      true
    );

  } finally {
    $('uploadButton').disabled = false;
  }
}

// ==========================================
// DELETE SONG
// ==========================================

async function deleteSong(id) {
  if (
    !state.isAdmin ||
    !confirm('Delete this song from Wiyane? This cannot be undone.')
  ) return;

  const song = state.songs.find(s => s.id === id);

  const { error } = await supabase
    .from('songs')
    .delete()
    .eq('id', id);

  if (error) {
    notify(error.message, true);
    return;
  }

  if (song?.audio_path) {
    const { error: storageError } = await supabase
      .storage
      .from('music-audio')
      .remove([song.audio_path]);

    if (storageError) {
      console.error('Audio cleanup error:', storageError);
    }
  }

  if (song?.artwork_path) {
    const { error: artworkError } = await supabase
      .storage
      .from('music-artwork')
      .remove([song.artwork_path]);

    if (artworkError) {
      console.error('Artwork cleanup error:', artworkError);
    }
  }

  state.songs = state.songs.filter(
    s => s.id !== id
  );

  state.liked.delete(id);

  state.adminStats = Object.fromEntries(
    Object.entries(state.adminStats)
      .filter(([songId]) => songId !== id)
  );

  renderAll();

  await loadAdminStats();

  notify('Song deleted from Wiyane.');
}

// ==========================================
// CREATE PLAYLIST
// ==========================================

async function createPlaylist(event) {
  event.preventDefault();

  if (!state.user) {
    return showModal('authModal');
  }

  const name = $('playlistName').value.trim();
  const description =
    $('playlistDescription').value.trim();

  if (!name) {
    return message(
      'playlistMessage',
      'Enter a playlist name.',
      true
    );
  }

  const { error } = await supabase
    .from('playlists')
    .insert({
      user_id: state.user.id,
      name,
      description
    });

  if (error) {
    return message(
      'playlistMessage',
      error.message,
      true
    );
  }

  $('playlistForm').reset();

  closeModal('playlistModal');

  await loadPlaylists();

  notify('Playlist created successfully on Wiyane.');
}

// ==========================================
// DOWNLOAD MUSIC
// ==========================================

async function downloadCurrent() {
  const song = state.current;

  if (!song) {
    return notify('Choose a song first.', true);
  }

  if (!song.allow_download) {
    return notify(
      'Downloads are disabled for this track.',
      true
    );
  }

  try {
    const { data, error } = await supabase
      .storage
      .from('music-audio')
      .download(song.audio_path);

    if (error) throw error;

    const objectUrl = URL.createObjectURL(data);

    const a = document.createElement('a');

    a.href = objectUrl;

    a.download =
      `${song.artist} - ${song.title}.mp3`
        .replace(/[\\/:*?"<>|]/g, '_');

    document.body.appendChild(a);

    a.click();
    a.remove();

    setTimeout(
      () => URL.revokeObjectURL(objectUrl),
      60000
    );

  } catch (error) {
    console.error('Download error:', error);

    notify(
      'Download failed. Please try again.',
      true
    );
  }
}

// ==========================================
// EVENT LISTENERS
// ==========================================

// Track actions and playlist opening.
document.addEventListener('click', async event => {
  const play = event.target.closest('[data-play]');
  const like = event.target.closest('[data-like]');
  const add = event.target.closest('[data-add]');
  const del = event.target.closest('[data-delete]');
  const addTo = event.target.closest('[data-add-to]');
  const openPlaylist = event.target.closest('[data-open-playlist]');

  if (play) {
    const queue = visibleSongs();
    await playSong(play.dataset.play, queue);
  }

  if (like) {
    await toggleLike(like.dataset.like);
  }

  if (add) {
    await openAddPlaylist(add.dataset.add);
  }

  if (del) {
    await deleteSong(del.dataset.delete);
  }

  if (addTo) {
    await addSongToPlaylist(addTo.dataset.addTo);
  }

  if (openPlaylist) {
    const playlist = state.playlists.find(
      p => p.id === openPlaylist.dataset.openPlaylist
    );

    if (!playlist) return;

    const ids = (playlist.playlist_songs || [])
      .map(item => item.song_id);

    const tracks = ids
      .map(id => state.songs.find(s => s.id === id))
      .filter(Boolean);

    state.customList = tracks;
    state.genre = null;

    $('searchInput').value = '';

    switchView('trending');

    $('allMusicTitle').textContent = playlist.name;
    $('allMusicEyebrow').textContent = 'PLAYLIST';
  }
});

// Close buttons.
document.querySelectorAll('[data-close]')
  .forEach(button => {
    button.addEventListener('click', () => {
      closeModal(button.dataset.close);
    });
  });

// Navigation.
document.querySelectorAll('[data-view]')
  .forEach(button => {
    button.addEventListener('click', () => {
      state.customList = null;
      state.genre = null;

      $('searchInput').value = '';

      switchView(button.dataset.view);
    });
  });

document.querySelectorAll('[data-view-link]')
  .forEach(button => {
    button.addEventListener('click', () => {
      switchView(button.dataset.viewLink);
    });
  });

// Genre filtering.
document.querySelectorAll('[data-genre]')
  .forEach(button => {
    button.addEventListener('click', () => {
      state.customList = null;

      $('searchInput').value = '';

      state.genre = button.dataset.genre;

      switchView('trending');

      $('allMusicTitle').textContent =
        `${state.genre} music`;

      $('allMusicEyebrow').textContent =
        'BROWSE BY GENRE';
    });
  });

// Search.
$('searchInput').addEventListener('input', () => {
  state.customList = null;
  state.genre = null;

  $('allMusicTitle').textContent = 'Search results';
  $('allMusicEyebrow').textContent = 'YOUR SEARCH';

  if ($('searchInput').value.trim()) {
    switchView('trending');
  } else {
    switchView('home');
  }

  renderList('allMusicList', visibleSongs());
});

// Explore buttons.
$('exploreButton').addEventListener('click', () => {
  $('trendingSection').scrollIntoView({
    behavior: 'smooth'
  });
});

$('heroTrending').addEventListener('click', () => {
  switchView('trending');
});

$('seeAllFeatured').addEventListener('click', () => {
  switchView('trending');
});

$('clearFilter').addEventListener('click', () => {
  state.customList = null;
  state.genre = null;

  $('searchInput').value = '';

  renderAll();
  switchView('home');
});

// Featured music.
$('featuredPlay').addEventListener('click', event => {
  if (event.currentTarget.dataset.play) {
    playSong(event.currentTarget.dataset.play);
  }
});

$('featuredLike').addEventListener('click', event => {
  if (event.currentTarget.dataset.like) {
    toggleLike(event.currentTarget.dataset.like);
  }
});

$('playerLike').addEventListener('click', () => {
  if (state.current) {
    toggleLike(state.current.id);
  }
});

// Player controls.
$('playPause').addEventListener('click', async () => {
  if (!audio.src) return;

  if (audio.paused) {
    try {
      await audio.play();
    } catch (error) {
      console.error(error);
      notify('Could not resume playback.', true);
    }
  } else {
    audio.pause();
  }
});

$('previousTrack').addEventListener('click', () => {
  playNext(-1);
});

$('nextTrack').addEventListener('click', () => {
  playNext(1);
});

audio.addEventListener('play', () => {
  $('playPause').textContent = 'Ⅱ';
});

audio.addEventListener('pause', () => {
  $('playPause').textContent = '▶';
});

audio.addEventListener('ended', () => {
  playNext(1);
});

audio.addEventListener('timeupdate', () => {
  $('progress').value =
    audio.duration
      ? audio.currentTime / audio.duration * 100
      : 0;

  $('currentTime').textContent =
    formatTime(audio.currentTime);

  $('duration').textContent =
    formatTime(audio.duration);
});

audio.addEventListener('error', () => {
  notify('Unable to load this audio file.', true);
});

$('progress').addEventListener('input', () => {
  if (audio.duration) {
    audio.currentTime =
      Number($('progress').value) / 100 * audio.duration;
  }
});

$('volume').addEventListener('input', () => {
  audio.volume = Number($('volume').value);
});

$('volumeToggle').addEventListener('click', () => {
  audio.muted = !audio.muted;

  $('volumeToggle').textContent =
    audio.muted ? '◖×' : '◖))';
});

$('downloadCurrent').addEventListener(
  'click',
  downloadCurrent
);

// Authentication buttons.
$('authButton').addEventListener('click', () => {
  state.user ? signOut() : openAuth();
});

$('topAuthButton').addEventListener('click', () => {
  state.user ? signOut() : openAuth();
});

$('profileChip').addEventListener('click', () => {
  state.user ? signOut() : openAuth();
});

document.addEventListener('click', event => {
  if (event.target.closest('#switchAuth')) {
    openAuth(
      state.authMode === 'signin'
        ? 'signup'
        : 'signin'
    );
  }
});

// Authentication form.
$('authForm').addEventListener('submit', async event => {
  event.preventDefault();

  if (!requireConfig()) return;

  message('authMessage', '');

  const email = $('authEmail').value.trim();
  const password = $('authPassword').value;

  $('authSubmit').disabled = true;

  try {
    const result =
      state.authMode === 'signin'
        ? await supabase.auth.signInWithPassword({
            email,
            password
          })
        : await supabase.auth.signUp({
            email,
            password
          });

    if (result.error) throw result.error;

    if (
      state.authMode === 'signup' &&
      !result.data.session
    ) {
      message(
        'authMessage',
        'Account created. Check your email to confirm your address, then sign in.'
      );

    } else {
      closeModal('authModal');

      await refreshSession();

      notify('Welcome to Wiyane.');
    }

  } catch (error) {
    message(
      'authMessage',
      error.message,
      true
    );

  } finally {
    $('authSubmit').disabled = false;
  }
});

// Admin dashboard.
$('openAdmin').addEventListener('click', async () => {
  if (!state.user) {
    openAuth();

    notify(
      'Sign in with your administrator account first.'
    );

    return;
  }

  showModal('adminModal');

  if (state.isAdmin) {
    await loadAdminStats();
  }
});

$('adminSignIn').addEventListener('click', () => {
  closeModal('adminModal');
  openAuth();
});

// Upload form.
$('uploadForm').addEventListener(
  'submit',
  uploadSong
);

// Create playlist.
$('createPlaylist').addEventListener('click', () => {
  if (!state.user) {
    return showModal('authModal');
  }

  showModal('playlistModal');
});

$('playlistForm').addEventListener(
  'submit',
  createPlaylist
);

// ==========================================
// INITIALISE WIYANE
// ==========================================

if (CONFIGURED) {

  // Avoid making additional Supabase requests
  // directly inside the auth state callback.
  supabase.auth.onAuthStateChange(
    (_event, session) => {

      state.user = session?.user || null;

      state.isAdmin =
        state.user?.app_metadata?.role === 'admin';

      setAuthUI();

      if (!state.user) {
        state.liked.clear();
        state.playlists = [];
        state.adminStats = {};

        renderAll();
        return;
      }

      setTimeout(async () => {
        await Promise.all([
          loadLikes(),
          loadPlaylists()
        ]);

        renderAll();

        if (state.isAdmin) {
          await loadAdminStats();
        }
      }, 0);
    }
  );

  await refreshSession();

  await loadSongs();

} else {

  setAuthUI();

  $('trendingList').innerHTML = `
    <div class="empty-state">
      Setup needed: add your Supabase URL and publishable key
      in app.js, then run the SQL in SETUP.md.
    </div>
  `;
}
