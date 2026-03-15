/**
 * ═══════════════════════════════════════════════════════════════
 * TOURNAMENT MANAGER — API MODULE
 * ═══════════════════════════════════════════════════════════════
 * 
 * Handles all backend API communication for tournament management
 * Replaces localStorage with persistent database storage
 * Integrates with organizer backend APIs
 */

'use strict';

/**
 * ═══════════════════════════════════════════════════════════════
 * API ENDPOINTS
 * ═══════════════════════════════════════════════════════════════
 */
const TournamentAPI = {
  // Tournament & Tournament Manager specific endpoints
  getTournament:     '../php/api/tournaments.php',
  enrolledTeams:     '../php/api/enrolled_teams.php',
  matches:           '../php/api/matches.php',
  matchEvents:       '../php/api/match_events.php',
  standings:         '../php/api/standings.php',
  bracket:           '../php/api/bracket.php',
  
  // Match result submission
  updateMatch:       '../php/api/matches.php',
  addMatchEvent:     '../php/api/add_match_event.php',
  
  // Auth
  auth:              '../php/api/auth.php',
};

/**
 * ═══════════════════════════════════════════════════════════════
 * STATE MANAGEMENT
 * ═══════════════════════════════════════════════════════════════
 */
const TournamentState = {
  // Tournament metadata
  tournament: null,
  tournamentId: null,
  managers: [], // List of managers assigned to this tournament

  // Team & Match data
  teams: [],
  matches: [],

  // Computed structures
  groups: { A: [], B: [], C: [], D: [] },
  knockout: { qf: [], sf: [], third: null, final: null, champion: null },

  // UI state
  isLoading: false,
  error: null,
  showingPicker: false, // true while the tournament picker overlay is visible
};

/**
 * ═══════════════════════════════════════════════════════════════
 * INITIALIZATION
 * ═══════════════════════════════════════════════════════════════
 */

/**
 * Initialize tournament manager for a specific tournament
 * Called on page load
 */
async function initializeTournamentManager(tournamentId = null) {
  try {
    TournamentState.isLoading = true;
    TournamentState.showingPicker = false;

    // 1. Get tournament ID from URL/storage cache
    if (!tournamentId) {
      tournamentId = getTournamentIdFromContext();
    }

    // 2. If no cached ID, fetch all assignments from backend
    if (!tournamentId) {
      const assigned = await fetchAllAssignedTournaments();
      if (!assigned || assigned.length === 0) {
        showToast('No tournament assigned. Contact your organizer.', 'error');
        return false;
      }
      if (assigned.length === 1) {
        tournamentId = assigned[0].id;
        sessionStorage.setItem('activeTournamentId', String(tournamentId));
      } else {
        // Multiple assignments — let the user pick
        TournamentState.showingPicker = true;
        TournamentState.isLoading = false;
        showTournamentPicker(assigned);
        return false;
      }
    }

    TournamentState.tournamentId = tournamentId;

    // 3. Fetch tournament details
    let tourney = await fetchTournamentDetails(tournamentId);

    // If tourney not found the cached ID is stale (e.g. different user was logged in).
    // Clear it and re-detect from backend assignments.
    if (!tourney) {
      sessionStorage.removeItem('activeTournamentId');
      localStorage.removeItem('activeTournamentId');
      const assigned = await fetchAllAssignedTournaments();
      if (!assigned || assigned.length === 0) {
        showToast('Failed to load tournament data. No assignment found.', 'error');
        return false;
      }
      if (assigned.length === 1) {
        tournamentId = assigned[0].id;
        sessionStorage.setItem('activeTournamentId', String(tournamentId));
        TournamentState.tournamentId = tournamentId;
        tourney = await fetchTournamentDetails(tournamentId);
      } else {
        TournamentState.showingPicker = true;
        TournamentState.isLoading = false;
        showTournamentPicker(assigned);
        return false;
      }
    }

    if (!tourney) {
      showToast('Failed to load tournament data', 'error');
      return false;
    }

    TournamentState.tournament = tourney;
    updateTournamentObject(tourney);

    // 4. Fetch enrolled teams for this tournament
    const teams = await fetchEnrolledTeams(tournamentId);
    TournamentState.teams = teams || [];

    // 5. Fetch all matches for this tournament
    const matches = await fetchMatches(tournamentId);
    TournamentState.matches = matches || [];
    buildGroupAndKnockoutStructures();

    // 6. Verify user is assigned as tournament manager
    const isAuthorized = await verifyTournamentManagerAccess(tournamentId);
    if (!isAuthorized) {
      showToast('You are not assigned to manage this tournament', 'error');
      redirectToHome();
      return false;
    }

    TournamentState.isLoading = false;
    return true;

  } catch (error) {
    console.error('Failed to initialize tournament manager:', error);
    TournamentState.error = error.message;
    showToast('Error initializing tournament manager', 'error');
    return false;
  }
}

/**
 * Get tournament ID from URL params or local storage cache.
 * Does NOT fetch from backend — that happens in initializeTournamentManager.
 */
function getTournamentIdFromContext() {
  // Try URL params first (highest priority)
  const urlParams = new URLSearchParams(window.location.search);
  const fromUrl = urlParams.get('tournamentId');
  if (fromUrl) {
    const id = parseInt(fromUrl);
    sessionStorage.setItem('activeTournamentId', String(id));
    return id;
  }
  // Try sessionStorage
  const fromSession = sessionStorage.getItem('activeTournamentId');
  if (fromSession) return parseInt(fromSession);
  // Try localStorage fallback
  const fromStorage = localStorage.getItem('activeTournamentId');
  if (fromStorage) return parseInt(fromStorage);
  return null;
}

/**
 * Fetch all tournaments this TM is assigned to from the backend.
 */
async function fetchAllAssignedTournaments() {
  try {
    const response = await fetch(TournamentAPI.getTournament, { credentials: 'include' });
    if (!response.ok) return [];
    const data = await response.json();
    return (!data.error && data.data) ? data.data : [];
  } catch (e) {
    console.error('Failed to fetch assigned tournaments:', e);
    return [];
  }
}

/**
 * Show the tournament picker overlay so the user can choose which tournament
 * to manage when they are assigned to more than one.
 */
function showTournamentPicker(tournaments) {
  const overlay = document.getElementById('tournamentPickerOverlay');
  const listEl  = document.getElementById('tournamentPickerList');
  if (!overlay || !listEl) {
    // Fallback: just pick the first one
    if (tournaments.length > 0) {
      const id = tournaments[0].id;
      sessionStorage.setItem('activeTournamentId', String(id));
      window.location.reload();
    }
    return;
  }
  listEl.innerHTML = tournaments.map(t => `
    <button class="tp-btn" onclick="selectTournamentAndInit(${t.id})">
      <span class="tp-name">${escapeHtmlSafe(t.name || 'Tournament')}</span>
      <span class="tp-meta">${escapeHtmlSafe(t.status || '')}${t.division ? ' · ' + escapeHtmlSafe(t.division) : ''}</span>
    </button>
  `).join('');
  overlay.style.display = 'flex';
}

/** Minimal HTML-escape helper used by the picker (avoids dependency on tournament-manager.js escapeHtml) */
function escapeHtmlSafe(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/**
 * Called when the user clicks a tournament in the picker.
 * Sets the active tournament and re-initialises the dashboard.
 */
async function selectTournamentAndInit(id) {
  sessionStorage.setItem('activeTournamentId', String(id));
  const overlay = document.getElementById('tournamentPickerOverlay');
  if (overlay) overlay.style.display = 'none';
  TournamentState.showingPicker = false;

  const success = await initializeTournamentManager(id);
  if (!success) {
    showToast('Failed to load tournament data.', 'error');
    redirectToHome();
    return;
  }
  // Run the post-init page setup defined in tournament-manager.js
  if (typeof finalizeDashboard === 'function') {
    await finalizeDashboard();
  }
}

if (typeof window !== 'undefined') {
  window.selectTournamentAndInit = selectTournamentAndInit;
}

/**
 * ═══════════════════════════════════════════════════════════════
 * FETCH FUNCTIONS
 * ═══════════════════════════════════════════════════════════════
 */

/**
 * Fetch tournament details by ID
 */
async function fetchTournamentDetails(id) {
  try {
    const response = await fetch(`${TournamentAPI.getTournament}?id=${id}`, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (data.error) throw new Error(data.message || 'Failed to fetch tournament');

    return data.data ? data.data[0] : null;
  } catch (error) {
    console.error('Error fetching tournament:', error);
    return null;
  }
}

/**
 * Fetch enrolled teams for a tournament
 */
async function fetchEnrolledTeams(tournamentId) {
  try {
    const response = await fetch(`${TournamentAPI.enrolledTeams}?tournament_id=${tournamentId}&status=approved`, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (data.error) throw new Error(data.message || 'Failed to fetch teams');

    return data.data || [];
  } catch (error) {
    console.error('Error fetching enrolled teams:', error);
    return [];
  }
}

/**
 * Fetch all matches for a tournament
 */
async function fetchMatches(tournamentId) {
  try {
    const response = await fetch(`${TournamentAPI.matches}?tournament_id=${tournamentId}`, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (data.error) throw new Error(data.message || 'Failed to fetch matches');

    return data.data || [];
  } catch (error) {
    console.error('Error fetching matches:', error);
    return [];
  }
}

/**
 * Fetch group standings
 */
async function fetchGroupStandings(tournamentId, group) {
  try {
    const response = await fetch(`${TournamentAPI.standings}?tournament_id=${tournamentId}&group=${group}`, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    return data.data || [];
  } catch (error) {
    console.error('Error fetching standings:', error);
    return [];
  }
}

/**
 * Fetch bracket structure
 */
async function fetchBracket(tournamentId) {
  try {
    const response = await fetch(`${TournamentAPI.bracket}?tournament_id=${tournamentId}`, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    return data.data || null;
  } catch (error) {
    console.error('Error fetching bracket:', error);
    return null;
  }
}

/**
 * ═══════════════════════════════════════════════════════════════
 * MUTATION FUNCTIONS (Write operations)
 * ═══════════════════════════════════════════════════════════════
 */

/**
 * Save match result
 */
async function saveMatchResult(matchId, homeScore, awayScore, status = 'finished', penalties = null) {
  try {
    const payload = {
      action: 'update_result',
      match_id: matchId,
      home_score: homeScore,
      away_score: awayScore,
      status: status,
      home_penalties: penalties?.home || null,
      away_penalties: penalties?.away || null,
    };
    
    const response = await fetch(TournamentAPI.updateMatch, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    if (data.error) throw new Error(data.message || 'Failed to save result');
    return data.data || { success: true };

  } catch (error) {
    console.error('Error saving match result:', error);
    throw error;
  }
}

/**
 * Add match event (goal, card, etc.)
 */
async function addMatchEvent(matchId, eventType, minute, playerId, playerName, teamId) {
  try {
    const payload = {
      tournament_match_id: matchId,
      event_type: eventType,
      minute: minute,
      player_id: playerId || null,
      player_name: playerName,
      team_id: teamId,
    };
    
    const response = await fetch(TournamentAPI.addMatchEvent, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    if (data.error) throw new Error(data.message || 'Failed to add event');
    return data.data || { success: true };

  } catch (error) {
    console.error('Error adding match event:', error);
    throw error;
  }
}

/**
 * Generate knockout round
 */
async function generateKnockoutRound(tournamentId, roundType, matchups) {
  try {
    const payload = {
      action: 'generate_round',
      tournament_id: tournamentId,
      round_type: roundType, // 'qf', 'sf', 'final'
      matchups: matchups,
    };
    
    const response = await fetch(TournamentAPI.matches, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    
    if (data.error) throw new Error(data.message || 'Failed to generate round');
    return data.data || [];
    
  } catch (error) {
    console.error('Error generating knockout round:', error);
    throw error;
  }
}

/**
 * Draw groups
 */
async function drawGroups(tournamentId, groups) {
  try {
    const payload = {
      action: 'draw_groups',
      tournament_id: tournamentId,
      groups: groups,
    };
    
    const response = await fetch(TournamentAPI.matches, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    
    if (data.error) throw new Error(data.message || 'Failed to draw groups');
    return true;
    
  } catch (error) {
    console.error('Error drawing groups:', error);
    throw error;
  }
}

/**
 * ═══════════════════════════════════════════════════════════════
 * AUTHORIZATION
 * ═══════════════════════════════════════════════════════════════
 */

/**
 * Verify current user has access to this tournament manager dashboard.
 * The PHP backend enforces actual assignment-based access control;
 * this check only validates the session role on the client side.
 */
async function verifyTournamentManagerAccess(tournamentId) {
  try {
    const userInfo = await getUserInfo();
    if (!userInfo) return false;
    return ['tournament_manager', 'organizer', 'admin'].includes(userInfo.role);
  } catch (error) {
    console.error('Error verifying access:', error);
    return false;
  }
}

/**
 * Get current user info
 */
async function getUserInfo() {
  try {
    if (typeof SessionHelper !== 'undefined' && SessionHelper.getUserInfo) {
      return new Promise((resolve) => {
        SessionHelper.getUserInfo((data) => {
          resolve(data?.user || null);
        });
      });
    }
    return null;
  } catch (error) {
    console.error('Error getting user info:', error);
    return null;
  }
}

/**
 * Fetch tournament managers
 */
async function fetchTournamentManagers(tournamentId) {
  try {
    const response = await fetch(`../php/api/managers.php?tournament_id=${tournamentId}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    
    const data = await response.json();
    return data.data || [];
  } catch (error) {
    console.error('Error fetching managers:', error);
    return [];
  }
}

/**
 * ═══════════════════════════════════════════════════════════════
 * DATA TRANSFORMATIONS & HELPERS
 * ═══════════════════════════════════════════════════════════════
 */

/**
 * Update global TOURNAMENT object from API data
 */
function updateTournamentObject(tourneyData) {
  if (typeof TOURNAMENT !== 'undefined') {
    TOURNAMENT.id = tourneyData.id;
    TOURNAMENT.name = tourneyData.name || '';
    TOURNAMENT.division = tourneyData.division || '';
    TOURNAMENT.ageGroup = tourneyData.ageGroup || tourneyData.age_group || '';
    TOURNAMENT.format = tourneyData.tournamentType === 'knockout' ? 'Knockout' : 'Group Stage + Knockout';
    TOURNAMENT.totalTeams = tourneyData.team_count || TournamentState.teams.length;
    TOURNAMENT.numGroups = tourneyData.num_groups || 0;
    TOURNAMENT.teamsPerGroup = tourneyData.teams_per_group || 0;
    TOURNAMENT.teamsQualify = tourneyData.teams_qualify || 0;
    TOURNAMENT.venue = tourneyData.venue || tourneyData.venue_name || '';
    TOURNAMENT.startDate = tourneyData.start_date || '';
    TOURNAMENT.endDate = tourneyData.end_date || '';
    TOURNAMENT.phase = tourneyData.status || 'pre-draw';
  }
}

/**
 * Build group and knockout structures from match data
 */
function buildGroupAndKnockoutStructures() {
  // Reset structures
  TournamentState.groups = { A: [], B: [], C: [], D: [] };
  TournamentState.knockout = { qf: [], sf: [], third: null, final: null, champion: null };
  
  if (typeof groups !== 'undefined') groups = { A: [], B: [], C: [], D: [] };
  if (typeof matches !== 'undefined') matches = [];
  if (typeof knockout !== 'undefined') knockout = { qf: [], sf: [], third: null, final: null, champion: null };
  
  // Sort matches by type
  TournamentState.matches.forEach(match => {
    if (match.match_type === 'group') {
      // Store match
      if (typeof matches !== 'undefined') {
        matches.push(transformMatch(match));
      }
      
      // Extract group membership
      if (match.group && !TournamentState.groups[match.group].includes(match.home_team_id)) {
        TournamentState.groups[match.group].push(match.home_team_id);
      }
      if (match.group && !TournamentState.groups[match.group].includes(match.away_team_id)) {
        TournamentState.groups[match.group].push(match.away_team_id);
      }
    } else if (match.match_type === 'qf') {
      if (typeof knockout !== 'undefined') knockout.qf.push(transformMatch(match));
    } else if (match.match_type === 'sf') {
      if (typeof knockout !== 'undefined') knockout.sf.push(transformMatch(match));
    } else if (match.match_type === 'final') {
      if (typeof knockout !== 'undefined') knockout.final = transformMatch(match);
    } else if (match.match_type === 'third') {
      if (typeof knockout !== 'undefined') knockout.third = transformMatch(match);
    }
  });
  
  // Sync to global state if they exist
  if (typeof groups !== 'undefined') {
    Object.assign(groups, TournamentState.groups);
  }
  if (typeof knockout !== 'undefined') {
    Object.assign(knockout, TournamentState.knockout);
  }
}

/**
 * Transform API match format to internal format
 */
function transformMatch(apiMatch) {
  return {
    id: apiMatch.id,
    type: apiMatch.match_type || 'group',
    group: apiMatch.group || null,
    homeId: apiMatch.home_team_id,
    awayId: apiMatch.away_team_id,
    homeScore: apiMatch.home_score,
    awayScore: apiMatch.away_score,
    homePen: apiMatch.home_penalties || null,
    awayPen: apiMatch.away_penalties || null,
    date: apiMatch.match_date,
    time: apiMatch.match_time,
    venue: apiMatch.venue,
    status: apiMatch.status || 'upcoming',
    events: apiMatch.events || [],
  };
}

/**
 * Get team by ID
 */
function getTeamFromState(id) {
  return TournamentState.teams.find(t => t.id === id) || null;
}

/**
 * Get match by ID
 */
function getMatchFromState(id) {
  return TournamentState.matches.find(m => m.id === id) || null;
}

/**
 * ═══════════════════════════════════════════════════════════════
 * UTILITY FUNCTIONS
 * ═══════════════════════════════════════════════════════════════
 */

/**
 * Refresh all tournament data from backend
 */
async function refreshTournamentData() {
  try {
    if (!TournamentState.tournamentId) return false;
    
    TournamentState.isLoading = true;
    
    // Fetch fresh data
    const [tourney, teams, matches] = await Promise.all([
      fetchTournamentDetails(TournamentState.tournamentId),
      fetchEnrolledTeams(TournamentState.tournamentId),
      fetchMatches(TournamentState.tournamentId),
    ]);
    
    // Update state
    TournamentState.tournament = tourney;
    TournamentState.teams = teams || [];
    TournamentState.matches = matches || [];
    
    updateTournamentObject(tourney);
    buildGroupAndKnockoutStructures();
    
    TournamentState.isLoading = false;
    return true;
  } catch (error) {
    console.error('Error refreshing tournament data:', error);
    TournamentState.isLoading = false;
    return false;
  }
}

/**
 * Redirect to home (login page)
 */
function redirectToHome() {
  setTimeout(() => {
    window.location.href = '../index.html';
  }, 2000);
}

/**
 * Export functions for use in main script
 */
if (typeof window !== 'undefined') {
  window.TournamentAPI = TournamentAPI;
  window.TournamentState = TournamentState;
  window.initializeTournamentManager = initializeTournamentManager;
  window.fetchTournamentDetails = fetchTournamentDetails;
  window.fetchEnrolledTeams = fetchEnrolledTeams;
  window.fetchMatches = fetchMatches;
  window.saveMatchResult = saveMatchResult;
  window.addMatchEvent = addMatchEvent;
  window.generateKnockoutRound = generateKnockoutRound;
  window.drawGroups = drawGroups;
  window.refreshTournamentData = refreshTournamentData;
  window.getTeamFromState = getTeamFromState;
  window.getMatchFromState = getMatchFromState;
}