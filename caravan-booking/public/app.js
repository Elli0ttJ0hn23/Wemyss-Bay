const today = new Date(); today.setHours(0,0,0,0);
let viewYear = today.getFullYear();
let viewMonth = today.getMonth();
let selStart = null, selEnd = null;
let blockedRanges = []; // [{start: Date, end: Date}] end is exclusive

const monthLabel = document.getElementById('calMonthLabel');
const grid = document.getElementById('calGrid');
const chipStart = document.getElementById('chipStart');
const chipEnd = document.getElementById('chipEnd');
const calStatus = document.getElementById('calStatus');
const formError = document.getElementById('formError');
const submitBtn = document.getElementById('submitBtn');
const depositNote = document.getElementById('depositNote');

const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const dow = ["Su","Mo","Tu","We","Th","Fr","Sa"];

function fmt(d){
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,'0')+"-"+String(d.getDate()).padStart(2,'0');
}
function fmtNice(d){
  return d.toLocaleDateString(undefined,{weekday:'short', day:'numeric', month:'short'});
}
function parseDate(s){
  // Parses "YYYY-MM-DD" as a local date, not UTC, to avoid off-by-one day bugs.
  const [y,m,d] = s.split('-').map(Number);
  return new Date(y, m-1, d);
}

function isDateBlocked(d){
  return blockedRanges.some(r => d >= r.start && d < r.end);
}

async function loadAvailability(){
  calStatus.textContent = "Checking live availability…";
  try{
    const res = await fetch('/api/availability');
    if(!res.ok) throw new Error('bad response');
    const data = await res.json();
    blockedRanges = data.map(r => ({ start: parseDate(r.start), end: parseDate(r.end) }));
    calStatus.textContent = "";
  }catch(err){
    calStatus.textContent = "Couldn't load live availability — please refresh.";
  }
  renderCalendar();
}

function renderCalendar(){
  grid.innerHTML = "";
  monthLabel.textContent = monthNames[viewMonth] + " " + viewYear;

  dow.forEach(d => {
    const el = document.createElement('div');
    el.className = 'cal-dow';
    el.textContent = d;
    grid.appendChild(el);
  });

  const firstDay = new Date(viewYear, viewMonth, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(viewYear, viewMonth+1, 0).getDate();

  for(let i=0;i<startOffset;i++){
    const el = document.createElement('div');
    el.className = 'cal-day empty';
    grid.appendChild(el);
  }

  for(let day=1; day<=daysInMonth; day++){
    const d = new Date(viewYear, viewMonth, day);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'cal-day';
    el.textContent = day;

    const isPast = d < today;
    const isBooked = isDateBlocked(d);

    if(isPast){
      el.classList.add('past');
      el.disabled = true;
    } else if(isBooked){
      el.classList.add('booked');
      el.disabled = true;
      el.title = 'Already booked or held';
    } else {
      el.classList.add('available');
      el.addEventListener('click', () => handleDayClick(d));
    }

    if(selStart && fmt(d) === fmt(selStart)) el.classList.add('selected');
    if(selEnd && fmt(d) === fmt(selEnd)) el.classList.add('selected');
    if(selStart && selEnd && d > selStart && d < selEnd) el.classList.add('in-range');

    grid.appendChild(el);
  }
}

function rangeHasBooked(start, end){
  let d = new Date(start);
  while(d < end){
    if(isDateBlocked(d)) return true;
    d.setDate(d.getDate()+1);
  }
  return false;
}

function handleDayClick(d){
  if(!selStart || (selStart && selEnd)){
    selStart = d; selEnd = null;
  } else if(d < selStart){
    selStart = d;
  } else {
    if(rangeHasBooked(selStart, d)){
      showError("That range includes a date that's booked or held. Please choose a different range.");
      return;
    }
    selEnd = d;
  }
  clearError();
  chipStart.textContent = selStart ? fmtNice(selStart) : "Select a date";
  chipEnd.textContent = selEnd ? fmtNice(selEnd) : "Select a date";
  renderCalendar();
}

function showError(msg){
  formError.textContent = msg;
  formError.classList.add('show');
}
function clearError(){
  formError.textContent = "";
  formError.classList.remove('show');
}

document.getElementById('prevMonth').addEventListener('click', () => {
  viewMonth--; if(viewMonth < 0){ viewMonth = 11; viewYear--; }
  renderCalendar();
});
document.getElementById('nextMonth').addEventListener('click', () => {
  viewMonth++; if(viewMonth > 11){ viewMonth = 0; viewYear++; }
  renderCalendar();
});

loadAvailability();

// --- Nav bar solidifies on scroll ---
const siteNav = document.getElementById('siteNav');
if(siteNav){
  window.addEventListener('scroll', () => {
    if(window.scrollY > 60) siteNav.classList.add('solid');
    else siteNav.classList.remove('solid');
  });
}

// --- Fade sections in as they scroll into view ---
const revealEls = document.querySelectorAll('.reveal');
if('IntersectionObserver' in window && revealEls.length){
  const io = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if(entry.isIntersecting){
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });
  revealEls.forEach(el => io.observe(el));
} else {
  revealEls.forEach(el => el.classList.add('in'));
}

// Fetch the deposit amount for display. There's no dedicated endpoint for this,
// so we surface it via a data attribute the server could inject — simplest is
// a small fixed line here; edit the amount to match DEPOSIT_AMOUNT_GBP on the server.
depositNote.textContent = "A deposit is charged by card to secure your dates. The remaining balance is paid on arrival.";

document.getElementById('bookingForm').addEventListener('submit', async function(e){
  e.preventDefault();
  clearError();

  if(!selStart || !selEnd){
    showError("Please select a check-in and check-out date on the calendar first.");
    return;
  }

  const name = document.getElementById('name').value;
  const email = document.getElementById('email').value;
  const phone = document.getElementById('phone').value;
  const message = document.getElementById('message').value;

  submitBtn.disabled = true;
  submitBtn.textContent = "Processing…";

  try{
    const res = await fetch('/api/book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        start: fmt(selStart),
        end: fmt(selEnd),
        name, email, phone, message
      })
    });
    const data = await res.json();

    if(!res.ok){
      showError(data.error || "Something went wrong. Please try again.");
      if(res.status === 409){
        // Someone else took the dates between page load and submit — refresh availability.
        await loadAvailability();
        selStart = null; selEnd = null;
        chipStart.textContent = "Select a date";
        chipEnd.textContent = "Select a date";
      }
      submitBtn.disabled = false;
      submitBtn.textContent = "Pay deposit & book";
      return;
    }

    window.location.href = data.checkoutUrl;
  }catch(err){
    showError("Network error — please check your connection and try again.");
    submitBtn.disabled = false;
    submitBtn.textContent = "Pay deposit & book";
  }
});
