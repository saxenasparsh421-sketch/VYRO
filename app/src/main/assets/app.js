(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const dateKey = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const todayKey = dateKey();
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = dateKey(tomorrow);
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const subjects = ['Biology', 'Chemistry', 'Physics'];
  const defaultReminders = [
    { title: 'Start your day', body: 'Check your VYRO plan and choose a realistic priority.', time: '07:30', enabled: true },
    { title: 'Meal check-in', body: 'Pause for a balanced meal and log what you ate.', time: '13:00', enabled: true },
    { title: 'Study and movement', body: 'Review your study target and planned activity.', time: '18:00', enabled: true },
    { title: 'Daily review', body: 'Add your daily note so tomorrow can adapt.', time: '21:30', enabled: true }
  ];

  const defaultState = () => ({
    version: 1,
    profile: { name: '', email: '', googleName: '', googleSignedIn: false, ageYears: '', activityLevel: 'light', studyFocus: '', dietPreference: 'vegetarian', heightCm: '', weightKg: '', onboarded: false, strengthCleared: false, reminders: defaultReminders },
    days: {},
    createdAt: new Date().toISOString()
  });

  let state = defaultState();
  let activePage = 'today';
  let toastTimer = null;
  let restTimer = null;
  let restRemaining = 0;
  let studyTicker = null;
  let imageBusy = false;

  function loadState() {
    try {
      const raw = window.VyroNative && window.VyroNative.loadState ? window.VyroNative.loadState() : localStorage.getItem('vyro_state');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') state = Object.assign(defaultState(), parsed);
      }
    } catch (error) {
      state = defaultState();
    }
    if (!state.profile) state.profile = defaultState().profile;
    state.profile = Object.assign(defaultState().profile, state.profile);
    if (!Array.isArray(state.profile.reminders)) state.profile.reminders = defaultReminders;
    if (!state.days || typeof state.days !== 'object') state.days = {};
    ensureLog(todayKey);
  }

  function saveState() {
    try {
      const raw = JSON.stringify(state);
      if (window.VyroNative && window.VyroNative.saveState) window.VyroNative.saveState(raw);
      else localStorage.setItem('vyro_state', raw);
    } catch (error) {
      showToast('Could not save this entry. Remove an older image and try again.');
    }
  }

  const emptyMeal = () => ({ main: '', dal: '', sabzi: '', extras: '' });
  const mealKeys = ['breakfast','lunch','snack','dinner'];
  const mealCategories = ['main','dal','sabzi','extras'];
  const mealLabels = { main:'Main meal', dal:'Dal / protein', sabzi:'Sabzi', extras:'Sides / extras' };
  const mealOptions = {
    main: ['Roti','Rice','Poha','Upma','Besan chilla','Oats','Idli','Dalia','Paratha','Khichdi','Vegetable pulao','Sandwich','Not eaten'],
    dal: ['Moong dal','Masoor dal','Arhar / toor dal','Chana dal','Urad dal','Rajma','Chole','Paneer','Soy chunks','Curd','Not part of this meal','Not eaten'],
    sabzi: ['Bhindi','Aloo gobhi','Palak','Lauki','Mixed vegetables','Aloo methi','Beans & carrot','Matar paneer','Not part of this meal','Not eaten'],
    extras: ['Curd','Salad','Seasonal fruit','Roasted chana','Nuts','Buttermilk','Milk','Not needed','Not eaten']
  };

  function normalizeMeal(value) {
    if (typeof value === 'string') return Object.assign(emptyMeal(), value ? { main: value } : {});
    return Object.assign(emptyMeal(), value && typeof value === 'object' ? value : {});
  }
  function mealSummary(value) {
    const meal = normalizeMeal(value);
    return mealCategories.filter((key) => meal[key] && !['Not eaten','Not part of this meal','Not needed'].includes(meal[key]))
      .map((key) => `${mealLabels[key]}: ${meal[key]}`).join(' · ');
  }
  function mealSlotCount(meals) { return mealKeys.filter((key) => mealSummary(meals[key])).length; }
  function previousDayKey() { const date = new Date(); date.setDate(date.getDate() - 1); return dateKey(date); }

  function ensureLog(key) {
    if (!state.days[key]) {
      state.days[key] = {
        date: key, runKm: '', runMinutes: '', workoutStatus: 'Not planned', sleepHours: '',
        waterGlasses: '', weightKg: '', energy: 'Normal', symptoms: '', note: '',
        meals: { breakfast: emptyMeal(), lunch: emptyMeal(), snack: emptyMeal(), dinner: emptyMeal() },
        studyMinutes: { Biology: 0, Chemistry: 0, Physics: 0 },
        chapters: [], workoutEntries: [], done: {}, stravaImage: '', stravaLabel: '', createdAt: new Date().toISOString()
      };
    }
    const log = state.days[key];
    if (!log.meals) log.meals = {};
    mealKeys.forEach((mealKey) => { log.meals[mealKey] = normalizeMeal(log.meals[mealKey]); });
    if (!log.studyMinutes) log.studyMinutes = { Biology: 0, Chemistry: 0, Physics: 0 };
    if (!log.done) log.done = {};
    if (!Array.isArray(log.chapters)) log.chapters = [];
    if (!Array.isArray(log.workoutEntries)) log.workoutEntries = [];
    return log;
  }

  const logToday = () => ensureLog(todayKey);
  const logTomorrow = () => ensureLog(tomorrowKey);
  const num = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  };
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const prettyDate = (date = new Date()) => date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const formatHours = (minutes) => minutes ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : '0h';
  const totalStudy = (log) => Math.max(num(log.totalStudyMinutes), subjects.reduce((sum, subject) => sum + num((log.studyMinutes || {})[subject]), 0)) + Math.floor(num(log.totalStudySeconds) / 60);

  function showToast(message) {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
  }

  function renderSignInGate(message) {
    $('signInGate').classList.remove('hidden');
    $('onboarding').classList.add('hidden');
    document.querySelector('.app-shell').classList.add('hidden');
    if (message) $('signInMessage').textContent = message;
  }

  function renderOnboarding() {
    $('signInGate').classList.add('hidden');
    $('onboarding').classList.remove('hidden');
    document.querySelector('.app-shell').classList.add('hidden');
    $('setupName').value = state.profile.name || state.profile.googleName || '';
    $('setupEmail').value = state.profile.email || '';
    $('setupAge').value = state.profile.ageYears || '';
    $('setupActivity').value = state.profile.activityLevel || 'light';
    $('setupHeight').value = state.profile.heightCm || '';
    $('setupWeight').value = state.profile.weightKg || '';
    $('setupStudy').value = state.profile.studyFocus || '';
    $('setupDiet').value = state.profile.dietPreference || 'vegetarian';
  }

  function completeOnboarding() {
    var name = $('setupName').value.trim();
    var email = state.profile.email || '';
    var age = $('setupAge').value.trim();
    var height = $('setupHeight').value.trim(), weight = $('setupWeight').value.trim();
    var studyFocus = $('setupStudy').value.trim();
    if (!state.profile.googleSignedIn || !/^[^\\s@]+@gmail\\.com$/i.test(email)) { showToast('Sign in with your Gmail account first.'); renderSignInGate(); return; }
    if (!name || !age || !height || !weight || !studyFocus) { showToast('Complete name, age, height, weight and study goal.'); return; }
    if (num(age) < 13 || num(age) > 100 || !Number.isInteger(Number(age))) { showToast('Please enter a valid age.'); return; }
    if (num(height) < 100 || num(height) > 230 || num(weight) < 25 || num(weight) > 200) { showToast('Please check the height and weight values.'); return; }
    Object.assign(state.profile, { name, email, ageYears:age, activityLevel:$('setupActivity').value, heightCm:height, weightKg:weight, studyFocus, dietPreference:$('setupDiet').value, onboarded:true });
    saveState(); $('onboarding').classList.add('hidden'); document.querySelector('.app-shell').classList.remove('hidden');
    renderPage('today'); showToast('Your VYRO profile is ready.');
  }

  function updateProfileAvatar() {
    const target = $('profileInitial');
    if (!target) return;
    const name = String(state.profile && state.profile.name || state.profile && state.profile.googleName || 'VYRO').trim();
    target.textContent = (Array.from(name)[0] || 'V').toLocaleUpperCase();
    $('openSettings').setAttribute('aria-label', name ? `Open ${name}'s profile and settings` : 'Open profile and settings');
  }

  function go(page) {
    activePage = page;
    document.querySelectorAll('.page').forEach((node) => node.classList.toggle('active', node.id === `page-${page}`));
    document.querySelectorAll('.nav-item').forEach((node) => node.classList.toggle('active', node.dataset.page === page));
    renderPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function trainingSchedule(date = new Date()) {
    const plans = {
      0: ['Recovery day', 'Rest, a relaxed walk or gentle mobility.', 'recovery'],
      1: ['Strength & stability', 'Only after clinician or physiotherapist clearance.', 'strength'],
      2: ['Easy run', 'Keep to your comfortable familiar distance and pace.', 'run'],
      3: ['Recovery & mobility', 'No hard session. Keep movement gentle.', 'recovery'],
      4: ['Easy run or walk', 'Choose the comfortable option for the day.', 'run'],
      5: ['Strength & stability', 'Only after clinician or physiotherapist clearance.', 'strength'],
      6: ['Optional easy run / walk', 'Keep it relaxed; skip it when tired.', 'run']
    };
    return plans[date.getDay()];
  }

  function taskList(log) {
    const plan = trainingSchedule(new Date());
    const strengthPending = plan[2] === 'strength' && !state.profile.strengthCleared;
    return [
      { id: 'movement', title: plan[0], detail: strengthPending ? 'Assessment first; no strength session yet' : plan[1], page: 'train', icon: '↗' },
      { id: 'food', title: 'Balanced meals', detail: 'Log what you actually eat', page: 'food', icon: '◌' },
      { id: 'study', title: 'Study session', detail: 'Track total focused study time', page: 'study', icon: '▤' },
      { id: 'review', title: 'Evening check-out', detail: 'Sleep, energy and one useful note', page: 'journal', icon: '☷' }
    ];
  }

  function renderToday() {
    const log = logToday();
    const tasks = taskList(log);
    const completed = tasks.filter((task) => log.done[task.id]).length;
    const progress = Math.round((completed / tasks.length) * 100);
    const runValue = log.runKm !== '' ? `${esc(log.runKm)} <span class="metric-unit">km</span>` : '—';
    const studyValue = totalStudy(log) ? formatHours(totalStudy(log)) : '—';
    const mealCount = mealSlotCount(log.meals);
    const schedule = trainingSchedule();
    const noteLine = log.note ? esc(log.note) : 'Add one note about how today went.';

    $('page-today').innerHTML = `
      <div class="eyebrow">${esc(prettyDate())}</div>
      <div class="page-heading">Your day, in balance.</div>
      <p class="subheading">A clear view of movement, food, study and recovery.</p>
      <div class="card hero-card" style="margin-top:17px">
        <div class="hero-date">VYRO DAILY OVERVIEW</div>
        <div class="hero-title">Build consistency, not pressure.</div>
        <div class="hero-copy">Your plan is a guide. It can change when your energy, routine or priorities change.</div>
        <div class="hero-bottom">
          <div class="hero-bottom-text"><strong>${completed} of ${tasks.length} daily check-ins</strong><span>${progress === 100 ? 'A balanced day logged.' : 'Small, steady actions are enough.'}</span></div>
          <div class="progress-ring" style="--progress:${progress}%"><b>${progress}%</b></div>
        </div>
      </div>
      <div class="metric-grid">
        <div class="metric"><div class="metric-label"><span>RUNNING</span><span>↗</span></div><div class="metric-value">${runValue}</div><div class="metric-foot">${log.runMinutes ? `${esc(log.runMinutes)} min logged` : 'No run logged yet'}</div></div>
        <div class="metric"><div class="metric-label"><span>STUDY</span><span>▤</span></div><div class="metric-value">${esc(studyValue)}</div><div class="metric-foot">NEET focus time</div></div>
        <div class="metric"><div class="metric-label"><span>MEALS</span><span>◌</span></div><div class="metric-value">${mealCount}<span class="metric-unit"> / 4</span></div><div class="metric-foot">Meals recorded</div></div>
        <div class="metric"><div class="metric-label"><span>SLEEP</span><span>☾</span></div><div class="metric-value">${log.sleepHours ? esc(log.sleepHours) : '—'}<span class="metric-unit">${log.sleepHours ? ' h' : ''}</span></div><div class="metric-foot">Last night's sleep</div></div>
      </div>
      <div class="section-head"><div class="section-title">Today's rhythm</div><span class="pill">${esc(schedule[0])}</span></div>
      <div class="task-list">${tasks.map((task) => `<button class="task ${log.done[task.id] ? 'done' : ''}" data-action="open-task" data-task="${task.id}" data-page="${task.page}"><span class="task-mark">${log.done[task.id] ? '✓' : task.icon}</span><span class="task-copy"><strong>${esc(task.title)}</strong><small>${esc(task.detail)}</small></span><span class="task-state">${log.done[task.id] ? 'Done' : 'Open'} →</span></button>`).join('')}</div>
      <div class="section-head"><div class="section-title">Daily note</div><button class="section-link" data-action="navigate" data-page="journal">Open journal →</button></div>
      <div class="card flat"><div class="eyebrow">WHAT SHOULD TOMORROW KNOW?</div><div style="font-size:13px;margin:7px 0 12px">${noteLine}</div><button class="btn secondary small" data-action="navigate" data-page="journal">Add today's note</button></div>
      <div class="small-note" style="text-align:center;padding:5px 12px 0">Your entries stay on this device unless you choose to share a backup.</div>`;
  }

  function renderTrain() {
    const log = logToday();
    const dayIndex = new Date().getDay();
    const plan = trainingSchedule();
    const weekOrder = [1,2,3,4,5,6,0];
    const dayLabels = {0:'Sun',1:'Mon',2:'Tue',3:'Wed',4:'Thu',5:'Fri',6:'Sat'};
    const weekCards = weekOrder.map((d) => {
      const date = new Date();
      const delta = d - date.getDay();
      date.setDate(date.getDate() + delta);
      const item = trainingSchedule(date);
      return `<div class="plan-day ${d === dayIndex ? 'today-plan' : ''}"><div><strong>${dayLabels[d]} · ${esc(item[0])}</strong><small>${esc(item[1])}</small></div><span class="pill">${d === dayIndex ? 'Today' : (item[2] === 'strength' ? 'Strength*' : item[2] === 'run' ? 'Easy' : 'Recovery')}</span></div>`;
    }).join('');
    const image = log.stravaImage ? `<img class="preview-img" src="${log.stravaImage}" alt="Saved running activity screenshot">` : '';
    const strengthContent = state.profile.strengthCleared ? `
      <div class="notice"><strong>Start gently.</strong> Follow the clinician or physiotherapist's instructions. Stop if you feel pain, dizziness, unusual breathlessness or loss of control.</div>
      <div class="exercise"><div><strong>Wall push-up</strong><p>Hands on a stable wall, body in one line. Bend elbows comfortably and push away smoothly. Keep breathing.</p></div><div class="exercise-meta">1–2 × 6–8<br>60–90s rest</div></div>
      <div class="exercise"><div><strong>Chair sit-to-stand</strong><p>Use a stable chair. Stand up smoothly, then sit with control. Keep the movement comfortable.</p></div><div class="exercise-meta">1–2 × 6–8<br>60–90s rest</div></div>
      <div class="exercise"><div><strong>Glute bridge</strong><p>Lie on your back with knees bent. Lift hips gently without arching your lower back.</p></div><div class="exercise-meta">1–2 × 8<br>60–90s rest</div></div>
      <div class="exercise"><div><strong>Bird dog</strong><p>On hands and knees, reach opposite arm and leg only as far as you can stay steady.</p></div><div class="exercise-meta">1 × 5 / side<br>60–90s rest</div></div>
      <div class="exercise"><div><strong>Standing calf raise</strong><p>Hold a stable support. Rise onto toes slowly and lower with control.</p></div><div class="exercise-meta">1–2 × 8<br>60s rest</div></div>
      <div class="timer-card" style="margin-top:12px"><div><div class="eyebrow">REST TIMER</div><div class="timer-display" id="restDisplay">01:00</div></div><button class="btn secondary" data-action="rest-timer">Start 60 sec</button></div>` : `
      <div class="notice"><strong>Strength guidance is paused.</strong> You previously described difficulty controlling push-up movements and unusual weakness. Get an in-person doctor or physiotherapist assessment before starting resistance exercises. This app cannot assess that safely.</div>
      <div class="toggle-row"><div><strong style="font-size:12px">Clinician / physio has cleared me</strong><div class="tiny">Enable the gentle exercise guide after professional clearance.</div></div><input class="switch" type="checkbox" id="clearanceToggle"></div>`;
    const exerciseLog = state.profile.strengthCleared ? `
      <div class="card"><div class="field"><label for="gymExercise">EXERCISE</label><select id="gymExercise"><option>Wall push-up</option><option>Chair sit-to-stand</option><option>Glute bridge</option><option>Bird dog</option><option>Standing calf raise</option></select></div>
      <div class="field-grid"><div class="field"><label for="gymSets">SETS</label><input id="gymSets" type="number" min="1" max="5" value="1"></div><div class="field"><label for="gymReps">REPS</label><input id="gymReps" type="number" min="1" max="20" value="6"></div></div>
      <button class="btn secondary full" data-action="save-exercise">Log completed exercise</button>
      ${log.workoutEntries.length ? `<div class="divider"></div>${log.workoutEntries.map((entry) => `<div class="stat-line"><span>${esc(entry.name)}</span><strong>${esc(entry.sets)} sets × ${esc(entry.reps)} reps</strong></div>`).join('')}` : '<div class="small-note" style="margin-top:9px">Completed exercises will appear here.</div>'}</div>` : '';
    $('page-train').innerHTML = `
      <div class="eyebrow">MOVEMENT & CONDITIONING</div><div class="page-heading">Train with intention.</div><p class="subheading">Your current comfortable running baseline is the starting point, not a target to beat every day.</p>
      <div class="section-head"><div class="section-title">This week's plan</div><span class="pill">Flexible schedule</span></div>
      ${weekCards}
      <div class="section-head"><div class="section-title">Strength guide</div><span class="pill">Beginner</span></div>
      <div class="card flat">${strengthContent}</div>
      ${exerciseLog}
      <div class="section-head"><div class="section-title">Log a run</div><span class="pill">Strava screenshot supported</span></div>
      <div class="card">
        <div class="field-grid"><div class="field"><label for="runKm">DISTANCE (KM)</label><input id="runKm" type="number" inputmode="decimal" min="0" max="50" step="0.1" placeholder="e.g. 3.0" value="${esc(log.runKm)}"></div><div class="field"><label for="runMinutes">DURATION (MIN)</label><input id="runMinutes" type="number" inputmode="numeric" min="0" max="600" step="1" placeholder="e.g. 22" value="${esc(log.runMinutes)}"></div></div>
        <div class="field"><label for="runEffort">HOW DID IT FEEL?</label><select id="runEffort"><option ${log.runEffort === 'Comfortable' ? 'selected' : ''}>Comfortable</option><option ${log.runEffort === 'A bit hard' ? 'selected' : ''}>A bit hard</option><option ${log.runEffort === 'Tired' ? 'selected' : ''}>Tired</option><option ${log.runEffort === 'Stopped early' ? 'selected' : ''}>Stopped early</option></select></div>
        <div class="upload-box"><div style="font-size:12px;font-weight:620">Add Strava activity screenshot</div><div class="tiny" style="margin:4px 0 10px">Upload a share card or activity screenshot. Enter distance and time above, then verify the values yourself.</div><input type="file" id="stravaFile" accept="image/*">${image}</div>
        ${log.stravaLabel ? `<div class="tiny" style="margin-top:7px">Attached: ${esc(log.stravaLabel)}</div>` : ''}
        <div class="form-actions" style="margin-top:12px"><button class="btn full" data-action="save-run">Save run</button></div>
        <div class="small-note" style="margin-top:8px">VYRO stores the image and your verified run figures locally. It does not connect to your Strava account or claim to read figures automatically.</div>
      </div>
      <div class="section-head"><div class="section-title">Movement timer</div><span class="tiny">Simple interval timer</span></div>
      <div class="timer-card"><div><div class="eyebrow">EASY INTERVAL</div><div class="timer-display" id="intervalDisplay">00:00</div></div><div class="button-row"><button class="btn secondary small" data-action="interval-start">Start</button><button class="btn ghost small" data-action="interval-stop">Reset</button></div></div>`;
    const toggle = $('clearanceToggle');
    if (toggle) toggle.checked = !!state.profile.strengthCleared;
  }

  function nextMealChoice(current, category) {
    if (!current || ['Not eaten','Not part of this meal','Not needed'].includes(current)) return '';
    const options = mealOptions[category].filter((item) => !['Not eaten','Not part of this meal','Not needed'].includes(item));
    const index = options.indexOf(current);
    return index < 0 ? '' : options[(index + 1) % options.length];
  }

  function tomorrowMealPlan() {
    const today = logToday();
    if (mealSlotCount(today.meals) === 0) return null;
    const plan = {};
    mealKeys.forEach((mealKey) => {
      const actual = normalizeMeal(today.meals[mealKey]);
      plan[mealKey] = {};
      mealCategories.forEach((category) => { plan[mealKey][category] = nextMealChoice(actual[category], category); });
    });
    return { plan, reason: 'Built from the meals you logged today. Logged choices are varied for tomorrow; anything not logged is left blank for you to choose.' };
  }

  function mealSelectHtml(target, mealKey, category, value) {
    const options = mealOptions[category];
    return `<div class="meal-select-field"><label for="${target}-${mealKey}-${category}">${mealLabels[category]}</label>
      <select id="${target}-${mealKey}-${category}"><option value="">Choose...</option>${options.map((option) => `<option value="${esc(option)}" ${value === option ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select></div>`;
  }

  function mealRowsHtml(target, meals) {
    const labels = { breakfast:'Breakfast', lunch:'Lunch', snack:'Snack', dinner:'Dinner' };
    return mealKeys.map((mealKey) => {
      const meal = normalizeMeal(meals && meals[mealKey]);
      return `<div class="meal-plan-row"><div class="meal-entry-title">${labels[mealKey]}</div>
        <div class="meal-select-grid">${mealCategories.map((category) => mealSelectHtml(target, mealKey, category, meal[category])).join('')}</div>
      </div>`;
    }).join('');
  }

  function readMealRows(target) {
    const meals = {};
    mealKeys.forEach((mealKey) => {
      meals[mealKey] = {};
      mealCategories.forEach((category) => {
        const field = document.getElementById(`${target}-${mealKey}-${category}`);
        meals[mealKey][category] = field ? field.value : '';
      });
    });
    return meals;
  }

  function compareWithYesterday() {
    const yesterday = state.days[previousDayKey()];
    const today = logToday();
    if (!yesterday || mealSlotCount(yesterday.meals || {}) === 0) {
      return 'Yesterday’s food log is not available yet. VYRO will start showing day-to-day meal comparisons once both days have entries.';
    }
    const changes = [];
    mealKeys.forEach((key) => {
      const before = mealSummary(yesterday.meals && yesterday.meals[key]);
      const now = mealSummary(today.meals && today.meals[key]);
      if (before && now) {
        changes.push(before === now ? `${key}: similar choices` : `${key}: changed from ${before} to ${now}`);
      }
    });
    return changes.length ? changes.join(' · ') : 'Add today’s meals to compare them with yesterday.';
  }

  function renderFood() {
    const log = logToday();
    const approved = state.mealPlans && state.mealPlans[tomorrowKey] ? state.mealPlans[tomorrowKey] : null;
    const draft = approved ? { plan: approved, reason: 'You reviewed and approved this plan.' } : tomorrowMealPlan();
    const todayCount = mealSlotCount(log.meals);
    const todayMeals = mealRowsHtml('todayMeal', log.meals);
    const tomorrowMeals = draft ? mealRowsHtml('tomorrowMeal', draft.plan) : '';
    const comparison = compareWithYesterday();
    $('page-food').innerHTML = `
      <div class="eyebrow">VEGETARIAN NUTRITION</div><div class="page-heading">Your food, your choices.</div>
      <p class="subheading">Choose what you actually ate. VYRO uses those entries—not a random menu—to prepare tomorrow’s suggestion.</p>
      <div class="notice" style="margin-top:16px"><strong>Balanced and practical.</strong> No calorie restriction or aggressive body-composition targets. Choose regular meals that fit your home food and appetite.</div>
      <div class="section-head"><div class="section-title">Today’s diet</div><span class="pill">${todayCount} of 4 meals logged</span></div>
      <div class="card">${todayMeals}<button class="btn full" data-action="save-meals" style="margin-top:14px">Save today’s diet</button></div>
      <div class="section-head"><div class="section-title">Compared with yesterday</div></div>
      <div class="comparison-panel">${esc(comparison)}</div>
      <div class="section-head"><div class="section-title">Tomorrow’s food chart</div><span class="pill">${approved ? 'Approved' : 'Review first'}</span></div>
      <div class="card meal-plan-card">
        <img class="meal-photo" src="food_thali.webp" alt="Home-style vegetarian thali with dal, roti, rice, sabzi and curd">
        ${draft ? `<p class="small-note">${esc(draft.reason)}</p>${tomorrowMeals}
          <button class="btn full" data-action="approve-meal-plan" style="margin-top:14px">${approved ? 'Update tomorrow’s plan' : 'Confirm tomorrow’s plan'}</button>`
          : '<div class="empty">No suggestions yet. Save at least one meal in today’s diet first. VYRO will then build tomorrow’s choices from your actual entries.</div>'}
      </div>
      <div class="section-head"><div class="section-title">Simple nutrition reminders</div></div>
      <div class="card flat"><div class="stat-line"><span>Protein variety</span><strong>Dal · chana · rajma · paneer · soy</strong></div><div class="stat-line"><span>Vegetables and fruit</span><strong>Use what is seasonal and available</strong></div><div class="stat-line"><span>Hydration</span><strong>Drink regularly through the day</strong></div></div>`;
  }

  function renderStudy() {
    const log = logToday();
    const total = totalStudy(log);
    const yesterday = state.days[previousDayKey()];
    const previousTotal = yesterday ? totalStudy(yesterday) : 0;
    const difference = total - previousTotal;
    const active = state.activeStudy && state.activeStudy.startedAt ? state.activeStudy : null;
    const elapsed = active ? Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000)) : 0;
    $('page-study').innerHTML = `
      <div class="eyebrow">STUDY ROUTINE</div><div class="page-heading">Focus. Then flow.</div><p class="subheading">One timer for every subject. No chapter names, no subject selection—just your total focused time.</p>
      <div class="card hero-card" style="margin-top:16px">
        <div class="eyebrow">TODAY’S TOTAL STUDY TIME</div><div class="study-total">${formatHours(total)}</div>
        <div class="hero-copy">${esc(state.profile.studyFocus || 'Your study goal')}</div>
        <div class="hero-bottom"><div class="hero-bottom-text"><strong>${previousTotal ? (difference >= 0 ? `+${formatHours(difference)}` : `−${formatHours(Math.abs(difference))}`) + ' vs yesterday' : 'Your first day of tracking'}</strong><span>Compare consistency, not just the clock.</span></div><span class="pill">Daily total</span></div>
      </div>
      <div class="section-head"><div class="section-title">Study session</div><span class="pill">All subjects combined</span></div>
      <div class="card"><div class="timer-card"><div><div class="eyebrow">${active ? 'STUDY SESSION RUNNING' : 'READY WHEN YOU ARE'}</div><div class="timer-display" id="studyDisplay">${pad(Math.floor(elapsed / 3600))}:${pad(Math.floor((elapsed % 3600) / 60))}:${pad(elapsed % 60)}</div></div><div class="button-row">${active ? '<button class="btn" data-action="study-stop">Finish session</button>' : '<button class="btn" data-action="study-start">Start session</button>'}</div></div>
        <div class="small-note" style="margin-top:12px">Tap Start when you begin. Tap Finish when you stop. Breaks stay outside the study total. You can pause tracking by finishing a session and start a fresh one later.</div>
      </div>
      <div class="section-head"><div class="section-title">Yesterday vs today</div></div>
      <div class="card flat"><div class="stat-line"><span>Yesterday</span><strong>${previousTotal ? esc(formatHours(previousTotal)) : 'No entry yet'}</strong></div><div class="stat-line"><span>Today</span><strong>${esc(formatHours(total))}</strong></div><div class="stat-line"><span>Difference</span><strong>${previousTotal ? (difference >= 0 ? '+' : '−') + esc(formatHours(Math.abs(difference))) : 'Build a baseline'}</strong></div></div>`;
    if (active) startStudyTicker();
  }

  function renderJournal() {
    const log = logToday();
    const historyRows = Object.keys(state.days).sort().reverse().slice(0, 7).map((key) => {
      const entry = state.days[key];
      const label = new Date(`${key}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const study = totalStudy(entry);
      return `<div class="stat-line"><span>${esc(label)}</span><strong>${entry.weightKg ? `${esc(entry.weightKg)} kg` : '—'} · ${entry.runKm ? `${esc(entry.runKm)} km` : 'no run'} · ${study ? esc(formatHours(study)) : 'no study log'}</strong></div>`;
    }).join('');
    $('page-journal').innerHTML = `
      <div class="eyebrow">DAILY CHECK-OUT</div><div class="page-heading">Tell VYRO how today went.</div><p class="subheading">Your notes help shape a more realistic plan for tomorrow.</p>
      <div class="card" style="margin-top:16px"><div class="field-grid"><div class="field"><label for="journalSleep">SLEEP (HOURS)</label><input type="number" id="journalSleep" min="0" max="24" step="0.5" inputmode="decimal" placeholder="e.g. 8" value="${esc(log.sleepHours)}"></div><div class="field"><label for="journalWater">WATER / DRINKS (GLASSES)</label><input type="number" id="journalWater" min="0" max="30" step="1" inputmode="numeric" placeholder="Optional" value="${esc(log.waterGlasses)}"></div></div>
        <div class="field-grid"><div class="field"><label for="journalWeight">WEIGHT (KG) · OPTIONAL</label><input type="number" id="journalWeight" min="20" max="250" step="0.1" inputmode="decimal" placeholder="Optional" value="${esc(log.weightKg)}"></div><div class="field"><label for="journalEnergy">ENERGY TODAY</label><select id="journalEnergy"><option ${log.energy === 'Low' ? 'selected' : ''}>Low</option><option ${log.energy === 'Normal' ? 'selected' : ''}>Normal</option><option ${log.energy === 'Good' ? 'selected' : ''}>Good</option><option ${log.energy === 'High' ? 'selected' : ''}>High</option></select></div></div>
        <div class="field"><label for="journalWorkout">WORKOUT STATUS</label><select id="journalWorkout"><option ${log.workoutStatus === 'Not planned' ? 'selected' : ''}>Not planned</option><option ${log.workoutStatus === 'Completed' ? 'selected' : ''}>Completed</option><option ${log.workoutStatus === 'Partial' ? 'selected' : ''}>Partial</option><option ${log.workoutStatus === 'Skipped' ? 'selected' : ''}>Skipped</option><option ${log.workoutStatus === 'Recovery' ? 'selected' : ''}>Recovery</option></select></div>
        <div class="field"><label for="journalSymptoms">ANY DISCOMFORT OR UNUSUAL SYMPTOMS? (OPTIONAL)</label><input id="journalSymptoms" maxlength="180" placeholder="e.g. felt unusually tired; leave blank if none" value="${esc(log.symptoms)}"></div>
        <div class="field"><label for="journalNote">EXTRA NOTE FOR TOMORROW</label><textarea id="journalNote" maxlength="800" placeholder="Schedule changes, food availability, energy, soreness, study load, something that went well...">${esc(log.note)}</textarea></div>
        <button class="btn full" data-action="save-journal">Save daily check-out</button>
      </div>
      <div class="section-head"><div class="section-title">Tomorrow's adaptive plan</div><span class="pill">Based on your entries</span></div>
      <div class="card flat" id="adaptivePlan">${renderAdaptivePlanText()}</div>
      <div class="section-head"><div class="section-title">Measurements</div><span class="tiny">For progress context only</span></div>
      <div class="card flat"><div class="field-grid"><div class="field"><label for="profileHeightInline">HEIGHT (CM)</label><input id="profileHeightInline" type="number" min="80" max="250" step="0.1" placeholder="Enter height" value="${esc(state.profile.heightCm)}"></div><div class="field"><label for="profileWeightInline">CURRENT WEIGHT (KG)</label><input id="profileWeightInline" type="number" min="20" max="250" step="0.1" placeholder="Enter weight" value="${esc(state.profile.weightKg)}"></div></div><button class="btn secondary full" data-action="save-measurements">Save measurements</button><div class="small-note" style="margin-top:8px">Height and weight are recorded for your own reference. They are not used to set restrictive food targets.</div></div>
      <div class="section-head"><div class="section-title">Recent history</div><span class="tiny">Last 7 recorded days</span></div><div class="card flat">${historyRows || '<div class="empty">Your history will appear as you add daily entries.</div>'}</div>
      <div class="section-head"><div class="section-title">Data & privacy</div></div><div class="card flat"><div class="small-note">Your profile, notes, screenshots and logs are saved locally on this phone. Sharing a backup is optional; there is no account or cloud sync.</div><button class="btn ghost full" style="margin-top:12px" data-action="backup">Share a VYRO backup</button></div>`;
  }

  function renderAdaptivePlanText() {
    const log = logToday();
    const note = `${log.note || ''} ${log.symptoms || ''}`.toLowerCase();
    const messages = [];
    if (log.sleepHours !== '' && num(log.sleepHours) < 7) messages.push("You logged a shorter night of sleep. Keep tomorrow's activity easy and protect an earlier bedtime; do not add extra training.");
    if (log.energy === 'Low' || note.includes('tired') || note.includes('fatigue')) messages.push('You reported low energy or fatigue. Prioritise recovery and reduce optional activity.');
    if (note.includes('busy') || note.includes('late') || note.includes('family') || note.includes('school')) messages.push('Your note mentions a busy schedule. Keep one realistic study priority and use a shorter movement session if needed.');
    if (note.includes('pain') || note.includes('dizzy') || note.includes('breath') || note.includes('chest')) messages.push('You mentioned a symptom or discomfort. Do not progress training; pause the relevant activity and discuss persistent or unusual symptoms with a trusted adult and clinician.');
    if (!messages.length) messages.push("No major adjustment is indicated from the entries so far. Follow tomorrow's planned easy session, regular vegetarian meals and study blocks.");
    const plan = trainingSchedule(tomorrow);
    return `<div class="eyebrow">${esc(dayNames[tomorrow.getDay()])} · ${esc(plan[0])}</div><div style="font-size:13px;margin:7px 0 10px">${esc(plan[1])}</div>${messages.map((m) => `<div class="stat-line"><span>${esc(m)}</span></div>`).join('')}<div class="small-note" style="margin-top:10px">This is an on-device planning suggestion based on your logs, not a medical assessment. Review it and make changes before following it.</div>`;
  }

  function renderSettings() {
    const profile = state.profile;
    const reminders = profile.reminders || defaultReminders;
    const rows = reminders.map((r, i) => `<div class="toggle-row"><div style="flex:1"><strong style="font-size:13px">${esc(r.title || `Reminder ${i + 1}`)}</strong><div class="tiny">${esc(r.body || '')}</div><input class="control reminder-time" data-index="${i}" type="time" value="${esc(r.time || '09:00')}" style="margin-top:7px;max-width:150px;padding:9px"></div><input class="switch reminder-enabled" data-index="${i}" type="checkbox" ${r.enabled ? 'checked' : ''}></div>`).join('');
    $('page-settings').innerHTML = `
      <div class="eyebrow">PERSONAL PROFILE</div><div class="page-heading">Your space.</div><p class="subheading">Your details, account and daily preferences.</p>
      <div class="card profile-summary" style="margin-top:16px">
        <div class="row" style="align-items:center">
          <div class="profile-large-initial">${esc((profile.name || profile.googleName || 'V').trim().slice(0,1).toUpperCase())}</div>
          <div style="min-width:0;flex:1"><div style="font-size:19px;font-weight:680;letter-spacing:-.03em">${esc(profile.name || profile.googleName || 'VYRO user')}</div><div class="small-note">${esc(profile.email || 'Gmail not connected')}</div></div>
          <span class="pill">Google linked</span>
        </div>
      </div>
      <div class="section-head"><div class="section-title">Profile details</div></div>
      <div class="card">
        <div class="field"><label for="settingsName">YOUR NAME</label><input id="settingsName" maxlength="50" value="${esc(profile.name || '')}" placeholder="Your name"></div>
        <div class="field"><label for="settingsEmail">GOOGLE ACCOUNT</label><input id="settingsEmail" type="email" readonly value="${esc(profile.email || '')}" placeholder="Sign in with Google"></div>
        <div class="field-grid">
          <div class="field"><label for="settingsAge">AGE (YEARS)</label><input type="number" id="settingsAge" min="13" max="100" step="1" value="${esc(profile.ageYears)}"></div>
          <div class="field"><label for="settingsHeight">HEIGHT (CM)</label><input type="number" id="settingsHeight" min="100" max="230" step="0.1" placeholder="e.g. 180" value="${esc(profile.heightCm)}"></div>
          <div class="field"><label for="settingsWeight">WEIGHT (KG)</label><input type="number" id="settingsWeight" min="25" max="200" step="0.1" placeholder="Optional" value="${esc(profile.weightKg)}"></div>
        </div>
        <div class="field"><label for="settingsStudy">WHAT ARE YOU STUDYING FOR?</label><input id="settingsStudy" maxlength="100" value="${esc(profile.studyFocus || '')}" placeholder="e.g. NEET 2027"></div>
        <div class="field-grid">
          <div class="field"><label for="settingsActivity">ACTIVITY LEVEL</label><select id="settingsActivity"><option value="light" ${profile.activityLevel === 'light' ? 'selected' : ''}>Lightly active</option><option value="moderate" ${profile.activityLevel === 'moderate' ? 'selected' : ''}>Moderately active</option><option value="active" ${profile.activityLevel === 'active' ? 'selected' : ''}>Active most days</option></select></div>
          <div class="field"><label for="settingsDiet">FOOD PREFERENCE</label><select id="settingsDiet"><option value="vegetarian" ${profile.dietPreference === 'vegetarian' ? 'selected' : ''}>Vegetarian</option><option value="vegan" ${profile.dietPreference === 'vegan' ? 'selected' : ''}>Vegan</option><option value="other" ${profile.dietPreference === 'other' ? 'selected' : ''}>Flexible</option></select></div>
        </div>
        <button class="btn full" data-action="save-settings-profile">Save profile changes</button>
        <p class="small-note" style="margin-top:10px">Your Gmail is used for sign-in. Your health and daily tracking data are stored locally on this phone in this version.</p>
      </div>
      <div class="section-head"><div class="section-title">Daily notifications</div><span class="pill">On this device</span></div><div class="card">${rows}<div class="button-row" style="margin-top:13px"><button class="btn full" data-action="save-reminders">Save reminder times</button><button class="btn secondary full" data-action="enable-notifications">Enable notifications</button><button class="btn ghost full" data-action="test-notification">Send test</button></div><div class="small-note" style="margin-top:10px">Allow notifications in Android settings. Reminder times follow your phone’s local time.</div></div>
      <div class="section-head"><div class="section-title">About VYRO</div></div><div class="card flat"><div class="stat-line"><span>App</span><strong>VYRO</strong></div><div class="stat-line"><span>Version</span><strong>1.3.0</strong></div><div class="stat-line"><span>Storage</span><strong>On this device</strong></div><div class="stat-line"><span>Appearance</span><strong>Section-based themes</strong></div><div class="small-note" style="margin-top:10px">VYRO adjusts planning suggestions from the entries you choose to record. It does not silently change its own code or prescribe medical treatment.</div></div>`;
  }

  function renderPage(page) {
    updateProfileAvatar();
    if (page === 'today') renderToday();
    if (page === 'train') renderTrain();
    if (page === 'food') renderFood();
    if (page === 'study') renderStudy();
    if (page === 'journal') renderJournal();
    if (page === 'settings') renderSettings();
  }

  function saveExercise() {
    if (!state.profile.strengthCleared) { showToast('Get professional clearance before logging resistance exercises.'); return; }
    const sets = num($('gymSets').value);
    const reps = num($('gymReps').value);
    if (!Number.isInteger(sets) || sets < 1 || sets > 5 || !Number.isInteger(reps) || reps < 1 || reps > 20) { showToast('Please check the sets and reps.'); return; }
    const log = logToday();
    log.workoutEntries.push({ name: $('gymExercise').value, sets, reps, time: new Date().toISOString() });
    log.workoutStatus = 'Completed'; log.done.movement = true;
    saveState(); renderTrain(); showToast('Exercise logged. Keep the next session recovery-friendly.');
  }

  function saveRun() {
    const km = $('runKm') ? $('runKm').value.trim() : '';
    const minutes = $('runMinutes') ? $('runMinutes').value.trim() : '';
    if ((km && (num(km) < 0 || num(km) > 50)) || (minutes && (num(minutes) < 0 || num(minutes) > 600))) {
      showToast('Please check the distance and duration.'); return;
    }
    const log = logToday();
    log.runKm = km; log.runMinutes = minutes;
    log.runEffort = $('runEffort') ? $('runEffort').value : 'Comfortable';
    log.done.movement = !!(km || log.workoutStatus === 'Completed');
    saveState(); renderTrain(); showToast('Run entry saved.');
  }

  function saveMeals() {
    const log = logToday();
    const meals = readMealRows('todayMeal');
    log.meals = meals;
    log.done.food = mealSlotCount(meals) > 0;
    if (state.mealPlans) delete state.mealPlans[tomorrowKey];
    saveState(); renderFood(); showToast("Today's diet saved. Tomorrow's proposal has been refreshed.");
  }

  function saveJournal() {
    const log = logToday();
    const sleep = $('journalSleep').value.trim();
    const weight = $('journalWeight').value.trim();
    if (sleep && (num(sleep) < 0 || num(sleep) > 24)) { showToast('Please enter sleep between 0 and 24 hours.'); return; }
    if (weight && (num(weight) < 20 || num(weight) > 250)) { showToast('Please check the weight entry.'); return; }
    log.sleepHours = sleep; log.waterGlasses = $('journalWater').value.trim();
    log.weightKg = weight; log.energy = $('journalEnergy').value; log.workoutStatus = $('journalWorkout').value;
    log.symptoms = $('journalSymptoms').value.trim(); log.note = $('journalNote').value.trim();
    log.done.review = true;
    if (weight) state.profile.weightKg = weight;
    saveState(); renderJournal(); showToast('Daily note saved. Tomorrow’s plan has been reviewed.');
  }

  function saveMeasurements() {
    const height = $('profileHeightInline').value.trim();
    const weight = $('profileWeightInline').value.trim();
    if (height && (num(height) < 80 || num(height) > 250)) { showToast('Please check the height entry.'); return; }
    if (weight && (num(weight) < 20 || num(weight) > 250)) { showToast('Please check the weight entry.'); return; }
    state.profile.heightCm = height; state.profile.weightKg = weight; saveState(); renderJournal(); showToast('Measurements saved.');
  }

  function saveSettingsProfile() {
    const name = $('settingsName').value.trim();
    const age = $('settingsAge').value.trim();
    const height = $('settingsHeight').value.trim();
    const weight = $('settingsWeight').value.trim();
    const studyFocus = $('settingsStudy').value.trim();
    if (!name) { showToast('Please enter your name.'); return; }
    if (height && (num(height) < 100 || num(height) > 230)) { showToast('Please check the height entry.'); return; }
    if (weight && (num(weight) < 25 || num(weight) > 200)) { showToast('Please check the weight entry.'); return; }
    if (age && (num(age) < 13 || num(age) > 100 || !Number.isInteger(Number(age)))) { showToast('Please check the age entry.'); return; }
    Object.assign(state.profile, {
      name, ageYears:age, heightCm:height, weightKg:weight, studyFocus,
      activityLevel:$('settingsActivity').value, dietPreference:$('settingsDiet').value
    });
    saveState(); updateProfileAvatar(); renderSettings(); showToast('Profile saved.');
  }

  function saveReminders() {
    const reminders = (state.profile.reminders || defaultReminders).map((r, i) => {
      const timeInput = document.querySelector(`.reminder-time[data-index="${i}"]`);
      const enabledInput = document.querySelector(`.reminder-enabled[data-index="${i}"]`);
      const time = timeInput ? timeInput.value : (r.time || '09:00');
      const parts = time.split(':').map(Number);
      return Object.assign({}, r, { time, hour: parts[0] || 0, minute: parts[1] || 0, enabled: enabledInput ? enabledInput.checked : !!r.enabled });
    });
    state.profile.reminders = reminders; saveState();
    const payload = reminders.map((r) => ({ title: r.title, body: r.body, hour: Number(r.time.split(':')[0]), minute: Number(r.time.split(':')[1]), enabled: r.enabled }));
    try {
      if (window.VyroNative && window.VyroNative.setReminders) window.VyroNative.setReminders(JSON.stringify(payload));
      else showToast('Reminder settings saved in this browser preview.');
    } catch (error) { showToast('Reminders saved; Android scheduling was unavailable.'); return; }
    showToast('Reminder schedule saved.'); renderSettings();
  }

  function startRestTimer() {
    clearInterval(restTimer); restRemaining = 60;
    const button = document.querySelector('[data-action="rest-timer"]');
    if (button) button.textContent = 'Running…';
    updateRestDisplay();
    restTimer = setInterval(() => {
      restRemaining -= 1; updateRestDisplay();
      if (restRemaining <= 0) { clearInterval(restTimer); restTimer = null; if (button) button.textContent = 'Start 60 sec'; showToast('Rest interval complete.'); }
    }, 1000);
  }

  function updateRestDisplay() {
    const target = $('restDisplay');
    if (target) target.textContent = `${pad(Math.floor(restRemaining / 60))}:${pad(restRemaining % 60)}`;
  }

  function startStudyTicker() {
    clearInterval(studyTicker);
    studyTicker = setInterval(() => {
      const target = $('studyDisplay');
      if (!target || !state.activeStudy) { clearInterval(studyTicker); return; }
      const elapsed = Math.max(0, Math.floor((Date.now() - state.activeStudy.startedAt) / 1000));
      target.textContent = `${pad(Math.floor(elapsed / 3600))}:${pad(Math.floor((elapsed % 3600) / 60))}:${pad(elapsed % 60)}`;
    }, 1000);
  }

  function startStudy() {
    if (state.activeStudy && state.activeStudy.startedAt) { showToast('A study timer is already running.'); return; }
    state.activeStudy = { startedAt: Date.now(), date: todayKey };
    saveState(); renderStudy(); showToast('Study timer started.');
  }

  function stopStudy() {
    if (!state.activeStudy) return;
    const active = state.activeStudy;
    const elapsedSeconds = Math.min(43200, Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000)));
    const log = ensureLog(active.date || todayKey);
    log.totalStudySeconds = num(log.totalStudySeconds) + elapsedSeconds;
    if (elapsedSeconds >= 60) log.done.study = true;
    delete state.activeStudy; saveState(); clearInterval(studyTicker); renderStudy();
    showToast(elapsedSeconds >= 60 ? `${Math.floor(elapsedSeconds / 60)} min added to total study time.` : 'Short session saved; total updates after a full minute.');
  }

  function shareBackup() {
    const backup = JSON.stringify({ app: 'VYRO', version: 1, exportedAt: new Date().toISOString(), data: state }, null, 2);
    try {
      if (window.VyroNative && window.VyroNative.shareBackup) window.VyroNative.shareBackup(backup);
      else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(backup).then(() => showToast('Backup JSON copied.')).catch(() => showToast('Backup sharing is unavailable in this preview.'));
      else showToast('Backup sharing is available in the Android app.');
    } catch (error) { showToast('Backup sharing failed.'); }
  }

  function handlePhoto(input) {
    const file = input.files && input.files[0];
    if (!file || imageBusy) return;
    if (!file.type || !file.type.startsWith('image/')) { showToast('Please choose an image file.'); input.value = ''; return; }
    imageBusy = true;
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        try {
          const max = 1100;
          const scale = Math.min(1, max / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
          const data = canvas.toDataURL('image/jpeg', 0.72);
          const log = logToday();
          Object.keys(state.days).sort().reverse().filter((key) => key !== todayKey).slice(5).forEach((key) => { state.days[key].stravaImage = ''; state.days[key].stravaLabel = ''; });
          log.stravaImage = data;
          log.stravaLabel = file.name.slice(0, 80);
          saveState(); renderTrain(); showToast('Strava screenshot attached. Verify the run figures before saving.');
        } catch (error) { showToast('Could not prepare that image. Try a smaller screenshot.'); }
        imageBusy = false;
      };
      image.onerror = () => { imageBusy = false; showToast('That image could not be opened.'); };
      image.src = reader.result;
    };
    reader.onerror = () => { imageBusy = false; showToast('Could not read that image.'); };
    reader.readAsDataURL(file);
  }

  function saveTaskDone(id) {
    const log = logToday(); log.done[id] = !log.done[id]; saveState(); renderToday();
  }

  window.onVyroGoogleSignInResult = function (name, email, error) {
    if (error) { showToast(error); $('signInMessage').textContent = error; return; }
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!/^[^\\s@]+@gmail\\.com$/.test(cleanEmail)) {
      showToast('Please select a personal Gmail account.');
      $('signInMessage').textContent = 'Use a personal @gmail.com account to continue.';
      return;
    }
    state.profile.googleSignedIn = true;
    state.profile.googleName = String(name || '').trim();
    state.profile.email = cleanEmail;
    if (!state.profile.name) state.profile.name = state.profile.googleName;
    saveState();
    if (state.profile.onboarded) {
      $('signInGate').classList.add('hidden');
      document.querySelector('.app-shell').classList.remove('hidden');
      updateProfileAvatar(); renderPage('today');
      showToast('Gmail linked to VYRO.');
    } else {
      renderOnboarding();
      showToast('Gmail verified. Complete your profile.');
    }
  };

  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-page]');
    if (nav && nav.classList.contains('nav-item')) { go(nav.dataset.page); return; }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'navigate') go(button.dataset.page);
    if (action === 'open-task') go(button.dataset.page);
    if (action === 'complete-onboarding') completeOnboarding();
    if (action === 'google-sign-in') { if (window.VyroNative && window.VyroNative.beginGoogleSignIn) window.VyroNative.beginGoogleSignIn(); else showToast('Google sign-in is available in the Android app.'); }
    if (action === 'approve-meal-plan') { const meals = readMealRows('tomorrowMeal'); if (mealKeys.some((key) => !mealCategories.some((category) => String(meals[key][category] || '').trim()))) { showToast('Choose at least one option for each meal before confirming.'); return; } state.mealPlans = state.mealPlans || {}; state.mealPlans[tomorrowKey] = meals; saveState(); renderFood(); showToast('Tomorrow’s meal chart approved.'); }
    if (action === 'save-run') saveRun();
    if (action === 'save-exercise') saveExercise();
    if (action === 'save-meals') saveMeals();
    if (action === 'save-journal') saveJournal();
    if (action === 'save-measurements') saveMeasurements();
    if (action === 'save-settings-profile') saveSettingsProfile();
    if (action === 'save-reminders') saveReminders();
    if (action === 'rest-timer') startRestTimer();
    if (action === 'study-start') startStudy();
    if (action === 'study-stop') stopStudy();
    if (action === 'backup') shareBackup();
    if (action === 'enable-notifications') {
      if (window.VyroNative && window.VyroNative.requestNotifications) window.VyroNative.requestNotifications();
      else showToast('Notification permission is available in the Android app.');
    }
    if (action === 'test-notification') {
      if (window.VyroNative && window.VyroNative.testNotification) window.VyroNative.testNotification();
      else showToast('Test notifications are available in the Android app.');
    }
    if (action === 'interval-start') {
      const display = $('intervalDisplay');
      if (display && !display.dataset.started) {
        display.dataset.started = String(Date.now());
        display.textContent = '00:00';
        const timer = setInterval(() => {
          if (!document.body.contains(display) || !display.dataset.started) { clearInterval(timer); return; }
          const elapsed = Math.floor((Date.now() - Number(display.dataset.started)) / 1000);
          display.textContent = `${pad(Math.floor(elapsed / 60))}:${pad(elapsed % 60)}`;
        }, 1000);
      }
    }
    if (action === 'interval-stop') {
      const display = $('intervalDisplay');
      if (display) { display.dataset.started = ''; display.textContent = '00:00'; }
    }
  });

  document.addEventListener('change', (event) => {
    if (event.target && event.target.id === 'stravaFile') handlePhoto(event.target);
    if (event.target && event.target.id === 'clearanceToggle') {
      state.profile.strengthCleared = event.target.checked;
      saveState(); renderTrain();
      showToast(event.target.checked ? 'Exercise guide unlocked. Follow professional guidance.' : 'Strength guide paused.');
    }
  });

  $('openSettings').addEventListener('click', () => go('settings'));
  loadState();
  if (!state.profile.googleSignedIn) renderSignInGate();
  else if (!state.profile.onboarded) renderOnboarding();
  else { $('signInGate').classList.add('hidden'); $('onboarding').classList.add('hidden'); document.querySelector('.app-shell').classList.remove('hidden'); renderPage('today'); }
  // Schedule default reminders once; Android still asks for permission before showing notifications.
  try {
    if (window.VyroNative && window.VyroNative.setReminders) {
      const payload = (state.profile.reminders || defaultReminders).map((r) => ({ title: r.title, body: r.body, hour: Number((r.time || '09:00').split(':')[0]), minute: Number((r.time || '09:00').split(':')[1]), enabled: r.enabled !== false }));
      window.VyroNative.setReminders(JSON.stringify(payload));
    }
  } catch (error) { /* The app remains usable without notifications. */ }
})();
