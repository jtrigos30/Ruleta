(() => {
  "use strict";

  const DEFAULT_PLAYERS = [
    "Carlos", "Mateo", "Sebastián", "Andrés",
    "Diego", "Santiago", "Nicolás", "Alejandro"
  ];

  const TEAM_PRESETS = {
    elite: [
      "Real Madrid", "Manchester City", "Bayern Múnich", "Paris Saint-Germain",
      "Liverpool", "Arsenal", "FC Barcelona", "Inter de Milán"
    ],
    nations: [
      "Argentina", "Francia", "Brasil", "España",
      "Inglaterra", "Alemania", "Portugal", "Colombia"
    ],
    troll: [
      "Inter Miami", "Al-Nassr", "Luton Town", "Sheffield United",
      "Wrexham", "San Marino", "Deportivo Pasto", "FC Andorra"
    ],
    mixed: [
      "Real Madrid", "Manchester City", "Paris Saint-Germain", "Bayern Múnich",
      "Luton Town", "San Marino", "Wrexham", "Sheffield United"
    ]
  };

  const PLAYER_COLORS = [
    "#059669", "#0284c7", "#7c3aed", "#db2777",
    "#d97706", "#0d9488", "#4f46e5", "#e11d48"
  ];

  const TEAM_COLORS = [
    "#0891b2", "#2563eb", "#059669", "#9333ea",
    "#ea580c", "#0d9488", "#4f46e5", "#be123c",
    "#0369a1", "#15803d", "#6d28d9", "#b45309"
  ];

  // Estado principal del torneo
  const state = {
    players: [...DEFAULT_PLAYERS],
    teams: [...TEAM_PRESETS.mixed],
    remainingPlayers: [...DEFAULT_PLAYERS],
    remainingTeams: [...TEAM_PRESETS.mixed],
    pairs: [[], [], [], []],
    assignedTeams: [null, null, null, null],
    drawnPlayersCount: 0,
    assignedTeamsCount: 0,
    isSpinningPlayers: false,
    isSpinningTeams: false,
    autoCompletingLastPair: false,
    playersAngle: 0,
    teamsAngle: 0,
    soundEnabled: true
  };

  // Configuración oculta del Modo Director (independiente por pareja y equipo)
  const directorConfig = {
    pairs: [
      { p1: "", p2: "" },
      { p1: "", p2: "" },
      { p1: "", p2: "" },
      { p1: "", p2: "" }
    ],
    teams: ["", "", "", ""]
  };

  // Referencias DOM
  const playersCanvas = document.getElementById("players-canvas");
  const teamsCanvas = document.getElementById("teams-canvas");
  const playersWrapper = document.getElementById("players-wheel-wrapper");
  const teamsWrapper = document.getElementById("teams-wheel-wrapper");
  const playersPrompt = document.getElementById("players-prompt");
  const playersPromptText = document.getElementById("players-prompt-text");
  const teamsPrompt = document.getElementById("teams-prompt");
  const teamsPromptText = document.getElementById("teams-prompt-text");
  const playersRemainingBadge = document.getElementById("players-remaining-badge");
  const teamsRemainingBadge = document.getElementById("teams-remaining-badge");
  const announcementTag = document.getElementById("announcement-tag");
  const announcementMsg = document.getElementById("announcement-msg");

  // Audio sintetizado con Web Audio API (sin dependencias externas)
  let audioCtx = null;
  function ensureAudio() {
    if (!state.soundEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTickSound(pitch = 520) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(160, ctx.currentTime + 0.035);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.035);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.04);
  }

  function playWinFanfare(isMajor = false) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const notes = isMajor ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const start = ctx.currentTime + idx * 0.075;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  }

  // Normalización insensible a mayúsculas, tildes y espacios
  function normalizeStr(str) {
    return (str || "")
      .toString()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  // Resuelve y valida las parejas configuradas en el Modo Director
  function resolveDirectorPairs() {
    const resolved = [null, null, null, null];
    const usedCanonical = new Set();
    const diagnostics = [];

    for (let i = 0; i < 4; i++) {
      const raw1 = directorConfig.pairs[i].p1.trim();
      const raw2 = directorConfig.pairs[i].p2.trim();

      if (!raw1 && !raw2) {
        diagnostics.push({ status: "random", text: "Aleatorio" });
        continue;
      }

      if (!raw1 || !raw2) {
        diagnostics.push({ status: "warn", text: "Falta 1 nombre" });
        continue;
      }

      const norm1 = normalizeStr(raw1);
      const norm2 = normalizeStr(raw2);

      if (norm1 === norm2) {
        diagnostics.push({ status: "warn", text: "Nombres repetidos" });
        continue;
      }

      const match1 = state.players.find((p) => normalizeStr(p) === norm1);
      const match2 = state.players.find((p) => normalizeStr(p) === norm2);

      if (!match1 || !match2) {
        diagnostics.push({ status: "warn", text: "Nombre no está en lista" });
        continue;
      }

      if (usedCanonical.has(match1) || usedCanonical.has(match2)) {
        diagnostics.push({ status: "warn", text: "Jugador ya usado en otra pareja" });
        continue;
      }

      usedCanonical.add(match1);
      usedCanonical.add(match2);
      resolved[i] = [match1, match2];
      diagnostics.push({ status: "valid", text: `Fijada: ${match1} + ${match2}` });
    }

    return { resolved, diagnostics };
  }

  // Selección discreta del siguiente jugador según las reglas del director
  function pickNextPlayerIndex() {
    const pool = state.remainingPlayers;
    if (pool.length <= 1) return 0;

    const targetPairIdx = Math.floor(state.drawnPlayersCount / 2);
    const { resolved } = resolveDirectorPairs();
    const forcedPair = resolved[targetPairIdx];

    // Si esta pareja tiene una regla válida, elegimos entre sus dos integrantes disponibles
    if (forcedPair) {
      const candidates = [];
      pool.forEach((name, idx) => {
        if (forcedPair.includes(name)) {
          candidates.push(idx);
        }
      });
      if (candidates.length > 0) {
        return candidates[Math.floor(Math.random() * candidates.length)];
      }
    }

    // Si esta pareja es aleatoria, protegemos a todos los jugadores reservados en OTRAS parejas forzadas (incluyendo Pareja 4)
    const reservedForOtherPairs = new Set();
    resolved.forEach((pairArr, idx) => {
      if (idx !== targetPairIdx && pairArr) {
        pairArr.forEach((name) => reservedForOtherPairs.add(name));
      }
    });

    const unreservedIndices = [];
    pool.forEach((name, idx) => {
      if (!reservedForOtherPairs.has(name)) {
        unreservedIndices.push(idx);
      }
    });

    if (unreservedIndices.length > 0) {
      return unreservedIndices[Math.floor(Math.random() * unreservedIndices.length)];
    }

    return Math.floor(Math.random() * pool.length);
  }

  // Selección discreta del siguiente equipo según las reglas del director
  function pickNextTeamIndex() {
    const pool = state.remainingTeams;
    if (pool.length <= 1) return 0;

    const targetPairIdx = state.assignedTeamsCount;
    const forcedTeam = directorConfig.teams[targetPairIdx];

    if (forcedTeam) {
      const exactIdx = pool.findIndex((t) => normalizeStr(t) === normalizeStr(forcedTeam));
      if (exactIdx !== -1) return exactIdx;
    }

    // Proteger equipos reservados para parejas posteriores
    const reservedTeams = new Set();
    for (let j = targetPairIdx + 1; j < 4; j++) {
      if (directorConfig.teams[j]) {
        reservedTeams.add(normalizeStr(directorConfig.teams[j]));
      }
    }

    const unreservedIndices = [];
    pool.forEach((teamName, idx) => {
      if (!reservedTeams.has(normalizeStr(teamName))) {
        unreservedIndices.push(idx);
      }
    });

    if (unreservedIndices.length > 0) {
      return unreservedIndices[Math.floor(Math.random() * unreservedIndices.length)];
    }

    return Math.floor(Math.random() * pool.length);
  }

  // Dibujo nítido de ruleta en Canvas con soporte High-DPI (Android / Retina)
  function drawWheel(canvas, items, rotationAngle, palette, emptyLabel) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const cssSize = rect.width || 320;
    const targetPx = Math.round(cssSize * dpr);

    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    const ctx = canvas.getContext("2d");
    const size = canvas.width;
    const center = size / 2;
    const radius = center - 6 * dpr;

    ctx.clearRect(0, 0, size, size);

    if (!items || items.length === 0) {
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#0f172a";
      ctx.fill();
      ctx.lineWidth = 4 * dpr;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.font = `700 ${Math.round(15 * dpr)}px 'Chakra Petch', sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(emptyLabel, center, center - 54 * dpr);
      return;
    }

    const count = items.length;
    const sliceAngle = (Math.PI * 2) / count;

    for (let i = 0; i < count; i++) {
      const start = rotationAngle + i * sliceAngle;
      const end = start + sliceAngle;

      ctx.beginPath();
      ctx.moveTo(center, center);
      ctx.arc(center, center, radius, start, end);
      ctx.closePath();

      ctx.fillStyle = palette[i % palette.length];
      ctx.fill();

      ctx.lineWidth = 2 * dpr;
      ctx.strokeStyle = "rgba(6, 9, 19, 0.72)";
      ctx.stroke();

      // Texto de la porción
      ctx.save();
      ctx.translate(center, center);
      ctx.rotate(start + sliceAngle / 2);

      const label = items[i];
      const fontSize = count > 8 ? 11.5 * dpr : 13.5 * dpr;
      ctx.font = `700 ${Math.round(fontSize)}px 'Inter', sans-serif`;
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 4 * dpr;

      const maxTextWidth = radius - 52 * dpr;
      let displayLabel = label;
      while (ctx.measureText(displayLabel).width > maxTextWidth && displayLabel.length > 4) {
        displayLabel = displayLabel.slice(0, -2) + "…";
      }

      ctx.fillText(displayLabel, radius - 16 * dpr, 0);
      ctx.restore();

      // Clavija metálica en el borde
      const pegX = center + Math.cos(start) * (radius - 5 * dpr);
      const pegY = center + Math.sin(start) * (radius - 5 * dpr);
      ctx.beginPath();
      ctx.arc(pegX, pegY, 3.2 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = "#f8fafc";
      ctx.fill();
    }

    // Aro exterior
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.stroke();
  }

  function renderAllWheels() {
    drawWheel(
      playersCanvas,
      state.remainingPlayers,
      state.playersAngle,
      PLAYER_COLORS,
      "¡PAREJAS LISTAS!"
    );
    drawWheel(
      teamsCanvas,
      state.remainingTeams,
      state.teamsAngle,
      TEAM_COLORS,
      "CLUBES ASIGNADOS"
    );
  }

  // Animación de giro con física de desaceleración suave
  function animateWheelSpin({ type, targetIndex, onComplete }) {
    const items = type === "players" ? state.remainingPlayers : state.remainingTeams;
    const count = items.length;
    const sliceAngle = (Math.PI * 2) / count;
    const startAngle = type === "players" ? state.playersAngle : state.teamsAngle;

    // Margen aleatorio dentro de la porción elegida para que luzca 100% natural
    const offsetFactor = 0.24 + Math.random() * 0.52;
    const pointerAngle = -Math.PI / 2;

    const desiredMod =
      (((pointerAngle - (targetIndex + offsetFactor) * sliceAngle) % (Math.PI * 2)) +
        Math.PI * 2) %
      (Math.PI * 2);
    const currentMod = ((startAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const delta = (desiredMod - currentMod + Math.PI * 2) % (Math.PI * 2);

    const extraTurns = (6 + Math.floor(Math.random() * 3)) * Math.PI * 2;
    const totalDelta = extraTurns + delta;
    const duration = 4100 + Math.random() * 550;
    const startTime = performance.now();

    let lastPegIndex = Math.floor((startAngle - pointerAngle) / sliceAngle);

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1);
      // Ease-out quartic para frenado realista
      const eased = 1 - Math.pow(1 - t, 4);
      const currentAngle = startAngle + totalDelta * eased;

      if (type === "players") {
        state.playersAngle = currentAngle;
      } else {
        state.teamsAngle = currentAngle;
      }

      const currentPegIndex = Math.floor((currentAngle - pointerAngle) / sliceAngle);
      if (currentPegIndex !== lastPegIndex) {
        lastPegIndex = currentPegIndex;
        playTickSound(type === "players" ? 560 : 640);
      }

      renderAllWheels();

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        onComplete();
      }
    }

    requestAnimationFrame(frame);
  }

  function setAnnouncement(tag, msg) {
    announcementTag.textContent = tag;
    announcementMsg.textContent = msg;
  }

  // Actualiza tarjetas del cuadro y estado interactivo de ambas ruletas
  function updateUI() {
    playersRemainingBadge.textContent =
      state.remainingPlayers.length > 0
        ? `${state.remainingPlayers.length} disponibles`
        : "Completado";

    teamsRemainingBadge.textContent =
      state.assignedTeamsCount < 4
        ? `${state.remainingTeams.length} en bombo`
        : "Completado";

    // Renderizar las 4 parejas
    for (let i = 0; i < 4; i++) {
      const card = document.getElementById(`pair-card-${i}`);
      const statusEl = document.getElementById(`pair-status-${i}`);
      const p0 = document.getElementById(`slot-p-${i}-0`);
      const p1 = document.getElementById(`slot-p-${i}-1`);
      const teamSlot = document.getElementById(`slot-t-${i}`);

      const members = state.pairs[i];
      const teamName = state.assignedTeams[i];

      if (members[0]) {
        p0.textContent = members[0];
        p0.classList.remove("empty");
      } else {
        p0.textContent = "Jugador 1";
        p0.classList.add("empty");
      }

      if (members[1]) {
        p1.textContent = members[1];
        p1.classList.remove("empty");
      } else {
        p1.textContent = "Jugador 2";
        p1.classList.add("empty");
      }

      if (teamName) {
        teamSlot.innerHTML = `<span class="team-icon">⚽</span><span class="team-name">${escapeHtml(teamName)}</span>`;
        teamSlot.classList.remove("empty");
      } else {
        teamSlot.innerHTML = `<span class="team-icon">🛡️</span><span class="team-name">Sin equipo asignado</span>`;
        teamSlot.classList.add("empty");
      }

      card.classList.toggle("complete", members.length === 2);
      card.classList.toggle("full-ready", members.length === 2 && Boolean(teamName));

      if (members.length === 2 && teamName) {
        statusEl.textContent = "Lista ✓";
      } else if (members.length === 2) {
        statusEl.textContent = "Falta club";
      } else if (i === 3) {
        statusEl.textContent = "Por descarte";
      } else {
        statusEl.textContent = members.length === 1 ? "1/2 jugadores" : "Pendiente";
      }
    }

    // Estado de Ruleta de Jugadores
    const playersDone = state.drawnPlayersCount >= 8 || state.autoCompletingLastPair;
    if (playersDone) {
      playersWrapper.classList.add("disabled");
      playersWrapper.classList.remove("spinning");
      playersPrompt.classList.add("locked");
      playersPromptText.textContent = state.autoCompletingLastPair
        ? "Asignando automáticamente Pareja 4..."
        : "¡Parejas Completas!";
    } else if (state.isSpinningPlayers) {
      playersWrapper.classList.add("spinning");
      playersPrompt.classList.remove("locked");
      playersPromptText.textContent = "Sorteando jugador...";
    } else {
      playersWrapper.classList.remove("disabled", "spinning");
      playersPrompt.classList.remove("locked");
      const nextPair = Math.floor(state.drawnPlayersCount / 2) + 1;
      const nextSlot = (state.drawnPlayersCount % 2) + 1;
      playersPromptText.textContent = `Toca la ruleta • Pareja ${nextPair} (Jugador ${nextSlot})`;
    }

    // Estado de Ruleta de Equipos (disponible en cuanto la pareja en turno tenga sus 2 jugadores)
    const nextTeamPairIdx = state.assignedTeamsCount;
    const canSpinTeams =
      nextTeamPairIdx < 4 &&
      state.pairs[nextTeamPairIdx].length === 2 &&
      !state.isSpinningTeams &&
      !state.autoCompletingLastPair;

    if (nextTeamPairIdx >= 4) {
      teamsWrapper.classList.add("disabled");
      teamsWrapper.classList.remove("spinning");
      teamsPrompt.classList.add("locked");
      teamsPrompt.classList.remove("cyan-active");
      teamsPromptText.textContent = "¡Todos los clubes asignados!";
    } else if (state.isSpinningTeams) {
      teamsWrapper.classList.add("spinning");
      teamsPrompt.classList.remove("locked");
      teamsPrompt.classList.add("cyan-active");
      teamsPromptText.textContent = `Sorteando club para Pareja ${nextTeamPairIdx + 1}...`;
    } else if (canSpinTeams) {
      teamsWrapper.classList.remove("disabled", "spinning");
      teamsPrompt.classList.remove("locked");
      teamsPrompt.classList.add("cyan-active");
      teamsPromptText.textContent = `Toca la ruleta • Club para Pareja ${nextTeamPairIdx + 1}`;
    } else {
      teamsWrapper.classList.add("disabled");
      teamsWrapper.classList.remove("spinning");
      teamsPrompt.classList.add("locked");
      teamsPrompt.classList.remove("cyan-active");
      teamsPromptText.textContent = `Completa primero la Pareja ${nextTeamPairIdx + 1}`;
    }
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function triggerSlotPop(elementId) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.classList.remove("pop-in");
    void el.offsetWidth;
    el.classList.add("pop-in");
  }

  // Acción: Girar Ruleta de Jugadores
  function handleSpinPlayers() {
    if (
      state.isSpinningPlayers ||
      state.autoCompletingLastPair ||
      state.drawnPlayersCount >= 8 ||
      state.remainingPlayers.length === 0
    ) {
      return;
    }

    ensureAudio();
    state.isSpinningPlayers = true;
    updateUI();

    const targetIdx = pickNextPlayerIndex();
    const chosenPlayer = state.remainingPlayers[targetIdx];

    animateWheelSpin({
      type: "players",
      targetIndex: targetIdx,
      onComplete: () => {
        state.isSpinningPlayers = false;

        const pairIdx = Math.floor(state.drawnPlayersCount / 2);
        const slotIdx = state.drawnPlayersCount % 2;

        state.pairs[pairIdx].push(chosenPlayer);
        state.remainingPlayers.splice(targetIdx, 1);
        state.drawnPlayersCount += 1;

        playWinFanfare(false);
        updateUI();
        renderAllWheels();
        triggerSlotPop(`slot-p-${pairIdx}-${slotIdx}`);

        // Al completarse el 6.º jugador (Pareja 3 lista), los 2 últimos pasan automáticamente a Pareja 4
        if (state.drawnPlayersCount === 6 && state.remainingPlayers.length === 2) {
          state.autoCompletingLastPair = true;
          setAnnouncement(
            `PAREJA 3 COMPLETA`,
            `${chosenPlayer} entra a Pareja 3. Pasando los 2 últimos jugadores a Pareja 4...`
          );
          updateUI();

          setTimeout(() => {
            const [lastP1, lastP2] = state.remainingPlayers;
            state.pairs[3] = [lastP1, lastP2];
            state.remainingPlayers = [];
            state.drawnPlayersCount = 8;
            state.autoCompletingLastPair = false;

            playWinFanfare(true);
            updateUI();
            renderAllWheels();
            triggerSlotPop("slot-p-3-0");
            triggerSlotPop("slot-p-3-1");

            setAnnouncement(
              "POR DESCARTE • PAREJA 4 FORMADA",
              `${lastP1} y ${lastP2} forman automáticamente la Pareja 4. ¡Listas las 4 parejas!`
            );
            checkTournamentComplete();
          }, 780);
        } else {
          setAnnouncement(
            `PAREJA ${pairIdx + 1}`,
            `¡${chosenPlayer} queda asignado a la Pareja ${pairIdx + 1}!`
          );
          checkTournamentComplete();
        }
      }
    });
  }

  // Acción: Girar Ruleta de Equipos
  function handleSpinTeams() {
    const pairIdx = state.assignedTeamsCount;
    if (
      state.isSpinningTeams ||
      state.autoCompletingLastPair ||
      pairIdx >= 4 ||
      state.pairs[pairIdx].length < 2 ||
      state.remainingTeams.length === 0
    ) {
      return;
    }

    ensureAudio();
    state.isSpinningTeams = true;
    updateUI();

    const targetIdx = pickNextTeamIndex();
    const chosenTeam = state.remainingTeams[targetIdx];

    animateWheelSpin({
      type: "teams",
      targetIndex: targetIdx,
      onComplete: () => {
        state.isSpinningTeams = false;
        state.assignedTeams[pairIdx] = chosenTeam;
        state.remainingTeams.splice(targetIdx, 1);
        state.assignedTeamsCount += 1;

        playWinFanfare(state.assignedTeamsCount === 4);
        updateUI();
        renderAllWheels();
        triggerSlotPop(`slot-t-${pairIdx}`);

        const duoNames = state.pairs[pairIdx].join(" y ");
        setAnnouncement(
          `CLUB ASIGNADO • PAREJA ${pairIdx + 1}`,
          `${duoNames} jugarán con ${chosenTeam}.`
        );

        checkTournamentComplete();
      }
    });
  }

  function checkTournamentComplete() {
    if (state.drawnPlayersCount === 8 && state.assignedTeamsCount === 4) {
      setAnnouncement(
        "¡SORTEO OFICIAL COMPLETO!",
        "Las 4 parejas y sus clubes están listos. ¡Que comience el torneo 2 vs 2!"
      );
      launchConfetti();
    }
  }

  // Reiniciar el sorteo conservando nombres, equipos y reglas ocultas
  function resetDraw() {
    if (state.isSpinningPlayers || state.isSpinningTeams || state.autoCompletingLastPair) return;
    state.remainingPlayers = [...state.players];
    state.remainingTeams = [...state.teams];
    state.pairs = [[], [], [], []];
    state.assignedTeams = [null, null, null, null];
    state.drawnPlayersCount = 0;
    state.assignedTeamsCount = 0;
    setAnnouncement(
      "SORTEO REINICIADO",
      "Toca directamente una ruleta para comenzar de nuevo."
    );
    updateUI();
    renderAllWheels();
  }

  // Confeti celebratorio
  function launchConfetti() {
    const canvas = document.getElementById("confetti-canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ["#10b981", "#06b6d4", "#f59e0b", "#f43f5e", "#a855f7", "#ffffff"];
    const particles = Array.from({ length: 130 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.4,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      vx: (Math.random() - 0.5) * 4,
      vy: 2.5 + Math.random() * 4.2,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.16,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    let frames = 0;
    function step() {
      frames++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });

      if (frames < 190) {
        requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    requestAnimationFrame(step);
  }

  // Gestión de Modales
  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
  }

  function closeAllModals() {
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => {
      m.classList.remove("open");
      m.setAttribute("aria-hidden", "true");
    });
  }

  // Renderizado del Modal Público (8 Jugadores y Lista de Equipos)
  let draftTeams = [];

  function openSetupModal() {
    const grid = document.getElementById("players-editor-grid");
    grid.innerHTML = "";
    state.players.forEach((name, idx) => {
      const wrap = document.createElement("div");
      wrap.className = "player-field-wrap";
      wrap.innerHTML = `
        <span class="player-num">#${idx + 1}</span>
        <input type="text" class="player-name-input" data-idx="${idx}" value="${escapeHtml(name)}" maxlength="24" placeholder="Jugador ${idx + 1}" />
      `;
      grid.appendChild(wrap);
    });

    draftTeams = [...state.teams];
    renderDraftTeams();
    openModal("modal-setup");
  }

  function renderDraftTeams() {
    const list = document.getElementById("teams-editor-list");
    list.innerHTML = "";
    draftTeams.forEach((team, idx) => {
      const item = document.createElement("div");
      item.className = "team-edit-item";
      item.innerHTML = `
        <input type="text" class="team-name-input" data-idx="${idx}" value="${escapeHtml(team)}" maxlength="32" />
        <button type="button" class="btn-remove-team" data-remove-idx="${idx}" title="Eliminar equipo">✕</button>
      `;
      list.appendChild(item);
    });
  }

  function saveSetupModal() {
    const playerInputs = document.querySelectorAll(".player-name-input");
    const newPlayers = [];
    const seen = new Set();

    playerInputs.forEach((inp, idx) => {
      let val = inp.value.trim() || `Jugador ${idx + 1}`;
      let uniqueVal = val;
      let suffix = 2;
      while (seen.has(normalizeStr(uniqueVal))) {
        uniqueVal = `${val} ${suffix++}`;
      }
      seen.add(normalizeStr(uniqueVal));
      newPlayers.push(uniqueVal);
    });

    const teamInputs = document.querySelectorAll(".team-name-input");
    const newTeams = [];
    teamInputs.forEach((inp) => {
      const val = inp.value.trim();
      if (val) newTeams.push(val);
    });

    if (newTeams.length < 4) {
      alert("Debes tener al menos 4 equipos en el bombo para las 4 parejas.");
      return;
    }

    state.players = newPlayers;
    state.teams = newTeams;
    closeModal("modal-setup");
    resetDraw();
  }

  // Renderizado del Panel Secreto (Modo Director)
  function openDirectorModal() {
    const datalist = document.getElementById("players-datalist");
    datalist.innerHTML = state.players
      .map((p) => `<option value="${escapeHtml(p)}"></option>`)
      .join("");

    const container = document.getElementById("director-pairs-container");
    container.innerHTML = "";

    const { diagnostics } = resolveDirectorPairs();

    for (let i = 0; i < 4; i++) {
      const card = document.createElement("div");
      card.className = "director-pair-card";
      const diag = diagnostics[i];
      const badgeClass =
        diag.status === "valid" ? "valid" : diag.status === "warn" ? "warn" : "";

      const teamOptions = [
        `<option value="">🎲 Aleatorio</option>`,
        ...state.teams.map((t) => {
          const selected =
            normalizeStr(directorConfig.teams[i]) === normalizeStr(t) ? "selected" : "";
          return `<option value="${escapeHtml(t)}" ${selected}>${escapeHtml(t)}</option>`;
        })
      ].join("");

      card.innerHTML = `
        <h5>
          <span>PAREJA ${i + 1} (${i < 2 ? "Llave 1" : "Llave 2"})</span>
          <span class="director-rule-badge ${badgeClass}" id="dir-badge-${i}">${escapeHtml(diag.text)}</span>
        </h5>
        <span class="director-label">Integrantes (escribe 2 nombres en cualquier orden):</span>
        <input type="text" list="players-datalist" class="dir-p1" data-pair="${i}" placeholder="Nombre 1 (opcional)" value="${escapeHtml(directorConfig.pairs[i].p1)}" />
        <input type="text" list="players-datalist" class="dir-p2" data-pair="${i}" placeholder="Nombre 2 (opcional)" value="${escapeHtml(directorConfig.pairs[i].p2)}" />
        <span class="director-label">Club asignado:</span>
        <select class="dir-team" data-pair="${i}">${teamOptions}</select>
      `;
      container.appendChild(card);
    }

    // Validación en vivo mientras el director escribe
    container.querySelectorAll(".dir-p1, .dir-p2").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.dataset.pair);
        directorConfig.pairs[idx].p1 = container.querySelector(`.dir-p1[data-pair="${idx}"]`).value;
        directorConfig.pairs[idx].p2 = container.querySelector(`.dir-p2[data-pair="${idx}"]`).value;
        const { diagnostics: liveDiag } = resolveDirectorPairs();
        for (let k = 0; k < 4; k++) {
          const b = document.getElementById(`dir-badge-${k}`);
          if (b) {
            b.textContent = liveDiag[k].text;
            b.className = `director-rule-badge ${
              liveDiag[k].status === "valid" ? "valid" : liveDiag[k].status === "warn" ? "warn" : ""
            }`;
          }
        }
      });
    });

    openModal("modal-director");
  }

  function saveDirectorModal() {
    const container = document.getElementById("director-pairs-container");
    for (let i = 0; i < 4; i++) {
      directorConfig.pairs[i].p1 = container.querySelector(`.dir-p1[data-pair="${i}"]`).value.trim();
      directorConfig.pairs[i].p2 = container.querySelector(`.dir-p2[data-pair="${i}"]`).value.trim();
      directorConfig.teams[i] = container.querySelector(`.dir-team[data-pair="${i}"]`).value;
    }
    closeModal("modal-director");
  }

  // Disparadores ocultos del Modo Director
  let titleTapCount = 0;
  let titleTapTimer = null;
  document.getElementById("secret-trigger-title").addEventListener("click", () => {
    titleTapCount++;
    clearTimeout(titleTapTimer);
    if (titleTapCount >= 3) {
      titleTapCount = 0;
      openDirectorModal();
    } else {
      titleTapTimer = setTimeout(() => {
        titleTapCount = 0;
      }, 850);
    }
  });

  document.getElementById("secret-trigger-version").addEventListener("click", () => {
    openDirectorModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.shiftKey && (e.key === "D" || e.key === "d")) {
      const activeTag = document.activeElement ? document.activeElement.tagName : "";
      if (activeTag !== "INPUT" && activeTag !== "TEXTAREA") {
        e.preventDefault();
        openDirectorModal();
      }
    } else if (e.key === "Escape") {
      closeAllModals();
    }
  });

  // Eventos de UI
  playersWrapper.addEventListener("click", handleSpinPlayers);
  playersPrompt.addEventListener("click", handleSpinPlayers);
  playersWrapper.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleSpinPlayers();
    }
  });

  teamsWrapper.addEventListener("click", handleSpinTeams);
  teamsPrompt.addEventListener("click", handleSpinTeams);
  teamsWrapper.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleSpinTeams();
    }
  });

  document.getElementById("btn-sound").addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    document.getElementById("sound-icon").textContent = state.soundEnabled ? "🔊" : "🔇";
  });

  document.getElementById("btn-open-setup").addEventListener("click", openSetupModal);
  document.getElementById("btn-save-setup").addEventListener("click", saveSetupModal);
  document.getElementById("btn-reset").addEventListener("click", resetDraw);

  document.getElementById("btn-add-team").addEventListener("click", () => {
    const inp = document.getElementById("new-team-input");
    const val = inp.value.trim();
    if (!val) return;
    // Sincronizar cambios actuales antes de re-renderizar
    document.querySelectorAll(".team-name-input").forEach((el, idx) => {
      draftTeams[idx] = el.value;
    });
    draftTeams.push(val);
    inp.value = "";
    renderDraftTeams();
  });

  document.getElementById("teams-editor-list").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-idx]");
    if (!btn) return;
    document.querySelectorAll(".team-name-input").forEach((el, idx) => {
      draftTeams[idx] = el.value;
    });
    const idx = Number(btn.dataset.removeIdx);
    draftTeams.splice(idx, 1);
    renderDraftTeams();
  });

  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const presetKey = btn.dataset.preset;
      if (TEAM_PRESETS[presetKey]) {
        draftTeams = [...TEAM_PRESETS[presetKey]];
        renderDraftTeams();
      }
    });
  });

  document.getElementById("btn-save-director").addEventListener("click", saveDirectorModal);
  document.getElementById("btn-clear-director").addEventListener("click", () => {
    for (let i = 0; i < 4; i++) {
      directorConfig.pairs[i] = { p1: "", p2: "" };
      directorConfig.teams[i] = "";
    }
    openDirectorModal();
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        closeModal(backdrop.id);
      }
    });
  });

  window.addEventListener("resize", renderAllWheels);

  // Inicialización
  updateUI();
  renderAllWheels();
})();