/* SGPA calculator for Semester I.
 *
 * You type the marks out of 100 for each paper; the calculator turns them into
 * grade points on the ten-point scale and averages those by credit. Credits
 * come from the university scheme — three each for Maths, Mechanics, CCP and
 * Professional Communication, two for Physics, fourteen in all.
 *
 * The band table below is the one assumption in the file. If Bundelkhand's
 * bands differ, change them here and nothing else needs touching.
 */
(function () {
  "use strict";

  var host = document.querySelector("[data-sgpa]");
  if (!host) return;

  /* each paper carries its own total; the sheet gives them in the Total column */

  /* marks, from the top down: the first band the mark reaches is the grade */
  var BANDS = [
    { min: 90, grade: "O", points: 10 },
    { min: 80, grade: "A+", points: 9 },
    { min: 70, grade: "A", points: 8 },
    { min: 60, grade: "B+", points: 7 },
    { min: 50, grade: "B", points: 6 },
    { min: 40, grade: "C", points: 5 },
    { min: 36, grade: "P", points: 4 },
    { min: 0, grade: "F", points: 0 }
  ];

  /* From the university's Study and Evaluation Scheme, B.Tech First Year,
     Semester I. Total marks and credits are the sheet's own columns; the pair
     of course codes on a row are the alternatives it offers, and this batch
     sits the second of each. Environment and Ecology and General Proficiency
     carry no credit, so they are not here: a zero-credit paper cannot move the
     average, and including it would only invite the question. */
  var SUBJECTS = [
    { code: "MA-1841", name: "Engineering Mathematics", credits: 3, max: 150 },
    { code: "PH-1843", name: "Engineering Physics", credits: 2, max: 75 },
    { code: "ME-1845", name: "Engineering Mechanics", credits: 3, max: 150 },
    { code: "CS-1847", name: "Computer Concepts & Programming", credits: 3, max: 150 },
    { code: "HU-1849", name: "Professional Communication", credits: 3, max: 150 },
    { code: "10854", name: "Engineering Mechanics Lab", credits: 1, max: 75 },
    { code: "10856", name: "Computer Programming Lab", credits: 1, max: 75 },
    { code: "10858", name: "Computer Aided Graphics Lab", credits: 1, max: 75 },
    { code: "10860", name: "Professional Communication Lab", credits: 1, max: 75 }
  ];

  var STORE = "bu-sgpa-v2";

  var rows = host.querySelector("[data-sgpa-rows]");
  var out = {
    value: host.querySelector("[data-sgpa-value]"),
    credits: host.querySelector("[data-sgpa-credits]"),
    points: host.querySelector("[data-sgpa-points]"),
    count: host.querySelector("[data-sgpa-count]")
  };

  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) || "{}") || {}; } catch (e) { saved = {}; }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { /* private mode */ }
  }

  function bandFor(percent) {
    for (var i = 0; i < BANDS.length; i++) {
      if (percent >= BANDS[i].min) return BANDS[i];
    }
    return BANDS[BANDS.length - 1];
  }

  function percentFor(marks, max) {
    return (marks / max) * 100;
  }

  function marksFor(subject) {
    var raw = saved[subject.code];
    if (raw === undefined || raw === "") return null;
    var value = parseFloat(raw);
    if (isNaN(value)) return null;
    return Math.max(0, Math.min(subject.max, value));
  }

  function build() {
    rows.innerHTML = SUBJECTS.map(function (subject) {
      var marks = marksFor(subject);
      return '<div class="sgpa__row">' +
        '<span class="sgpa__subject">' +
          '<span class="sgpa__name">' + subject.name + "</span>" +
          '<span class="sgpa__credit">' + subject.credits +
            (subject.credits === 1 ? " credit" : " credits") + " · out of " + subject.max + "</span>" +
        "</span>" +
        '<span class="sgpa__field">' +
          '<label class="sgpa__pick">' +
            '<span class="sr-only">Marks out of ' + subject.max + " for " + subject.name + "</span>" +
            '<input type="number" inputmode="numeric" min="0" max="' + subject.max + '" step="1" ' +
              'placeholder="--" data-marks="' + subject.code + '"' +
              (marks === null ? "" : ' value="' + marks + '"') + ">" +
          "</label>" +
          '<span class="sgpa__grade" data-grade-for="' + subject.code + '">' +
            (marks === null ? "" : bandFor(percentFor(marks, subject.max)).grade) +
          "</span>" +
        "</span>" +
      "</div>";
    }).join("");
  }

  function paintGrades() {
    SUBJECTS.forEach(function (subject) {
      var node = host.querySelector('[data-grade-for="' + subject.code + '"]');
      if (!node) return;
      var marks = marksFor(subject);
      var band = marks === null ? null : bandFor(percentFor(marks, subject.max));
      node.textContent = band ? band.grade : "";
      node.classList.toggle("is-fail", !!band && band.points === 0);
    });
  }

  function compute() {
    var credits = 0;
    var points = 0;
    var graded = 0;

    SUBJECTS.forEach(function (subject) {
      var marks = marksFor(subject);
      if (marks === null) return;
      graded++;
      credits += subject.credits;
      points += subject.credits * bandFor(percentFor(marks, subject.max)).points;
    });

    var sgpa = credits ? (points / credits) : null;

    out.value.textContent = sgpa === null ? "--" : sgpa.toFixed(2);
    out.credits.textContent = credits;
    out.points.textContent = points;
    out.count.textContent = graded + " of " + SUBJECTS.length;

    host.classList.toggle("is-empty", sgpa === null);
  }

  host.addEventListener("input", function (event) {
    var field = event.target.closest ? event.target.closest("input[data-marks]") : null;
    if (!field) return;

    var code = field.getAttribute("data-marks");
    var raw = field.value.trim();

    if (raw === "") {
      delete saved[code];
    } else {
      var value = parseFloat(raw);
      if (isNaN(value)) return;
      var cap = parseFloat(field.getAttribute("max")) || 100;
      if (value > cap) { value = cap; field.value = cap; }
      if (value < 0) { value = 0; field.value = 0; }
      saved[code] = value;
    }

    save();
    paintGrades();
    compute();
  });

  var reset = host.querySelector("[data-sgpa-reset]");
  if (reset) {
    reset.addEventListener("click", function () {
      saved = {};
      save();
      build();
      compute();
    });
  }

  build();
  compute();
})();
