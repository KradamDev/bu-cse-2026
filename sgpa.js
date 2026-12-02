/* SGPA calculator for Semester I.
 *
 * Credits come from the university's scheme: the four theory papers with three
 * credits, Physics with two, Environment and Ecology with none, and every lab
 * with one. Grade points follow the ten-point scale, and both live in the two
 * tables below so a change is one line, not a hunt through the file.
 *
 * The arithmetic is deliberately visible: the result panel shows the credits
 * counted and the points earned, so a student can check the number against the
 * result card instead of trusting a black box.
 */
(function () {
  "use strict";

  var host = document.querySelector("[data-sgpa]");
  if (!host) return;

  var GRADES = [
    { key: "", label: "--", points: null },
    { key: "O", label: "O", points: 10 },
    { key: "A+", label: "A+", points: 9 },
    { key: "A", label: "A", points: 8 },
    { key: "B+", label: "B+", points: 7 },
    { key: "B", label: "B", points: 6 },
    { key: "C", label: "C", points: 5 },
    { key: "P", label: "P", points: 4 },
    { key: "F", label: "F", points: 0 }
  ];

  var SUBJECTS = [
    { code: "MA-1841", name: "Engineering Mathematics", credits: 3 },
    { code: "PH-1843", name: "Engineering Physics", credits: 2 },
    { code: "ME-1845", name: "Engineering Mechanics", credits: 3 },
    { code: "CS-1847", name: "Computer Concepts & Programming", credits: 3 },
    { code: "HU-1849", name: "Professional Communication", credits: 3 },
    { code: "CE-1851", name: "Environment & Ecology", credits: 0 },
    { code: "10854", name: "Engineering Mechanics Lab", credits: 1 },
    { code: "10856", name: "CCP Lab", credits: 1 },
    { code: "10858", name: "Computer Aided Graphics Lab", credits: 1 },
    { code: "10860", name: "Professional Communication Lab", credits: 1 }
  ];

  var STORE = "bu-sgpa-v1";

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

  function pointsFor(key) {
    for (var i = 0; i < GRADES.length; i++) {
      if (GRADES[i].key === key) return GRADES[i].points;
    }
    return null;
  }

  function build() {
    rows.innerHTML = SUBJECTS.map(function (subject, index) {
      var options = GRADES.map(function (grade) {
        var selected = (saved[subject.code] || "") === grade.key ? " selected" : "";
        return '<option value="' + grade.key + '"' + selected + '>' + grade.label + "</option>";
      }).join("");

      var zero = subject.credits === 0;
      return '<div class="sgpa__row' + (zero ? " sgpa__row--zero" : "") + '">' +
        '<span class="sgpa__subject">' +
          '<span class="sgpa__name">' + subject.name + "</span>" +
          '<span class="sgpa__credit">' + (zero ? "no credit" : subject.credits +
            (subject.credits === 1 ? " credit" : " credits")) + "</span>" +
        "</span>" +
        '<label class="sgpa__pick">' +
          '<span class="sr-only">Grade for ' + subject.name + "</span>" +
          '<select data-grade="' + subject.code + '" data-index="' + index + '">' + options + "</select>" +
        "</label>" +
      "</div>";
    }).join("");
  }

  function compute() {
    var credits = 0;
    var points = 0;
    var graded = 0;

    SUBJECTS.forEach(function (subject) {
      var key = saved[subject.code];
      var grade = pointsFor(key);
      if (grade === null) return;
      graded++;
      if (subject.credits === 0) return;
      credits += subject.credits;
      points += subject.credits * grade;
    });

    var sgpa = credits ? (points / credits) : null;

    out.value.textContent = sgpa === null ? "--" : sgpa.toFixed(2);
    out.credits.textContent = credits;
    out.points.textContent = points;
    out.count.textContent = graded + " of " + SUBJECTS.length;

    host.classList.toggle("is-empty", sgpa === null);
  }

  host.addEventListener("change", function (event) {
    var select = event.target.closest ? event.target.closest("select[data-grade]") : null;
    if (!select) return;
    saved[select.getAttribute("data-grade")] = select.value;
    save();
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
