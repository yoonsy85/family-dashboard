/**
 * 거실 대시보드용 일정 백엔드 (Google Apps Script, 무료)
 *
 * 하는 일: 가족 공용 캘린더에서 앞으로 며칠간의 일정을 읽어
 *          제목·시작·종료·종일 여부·가족 구분만 JSON으로 돌려준다.
 *          참석자, 설명, 장소, 이메일은 보내지 않는다.
 *
 * 스크립트 속성 (프로젝트 설정 > 스크립트 속성)
 *   CALENDAR_ID          가족 공용 캘린더 ID (캘린더 설정 > 캘린더 통합 > 캘린더 ID)
 *   TOKEN                setup()을 한 번 실행하면 자동으로 만들어짐
 *   HOLIDAY_CALENDAR_ID  (선택) 공휴일 캘린더 ID. 비우면 공휴일은 보내지 않음
 *                        구글 캘린더 목록에 '대한민국의 휴일'을 추가한 뒤
 *                        ko.south_korea.official#holiday@group.v.calendar.google.com
 *   ALIASES              (선택) 화면에 그대로 보이면 곤란한 제목 치환표. 예: {"치과":"병원 일정"}
 *   OWNERS               (선택) 제목으로 주인을 알아보는 표. 예: {"홍":"아빠","김":"엄마","길동":"아들"}
 *                        한 글자는 제목 맨 앞 "홍)" "홍:" 처럼 쓸 때만, 두 글자 이상은 제목 어디에 있어도 인식
 */

var WHO_RE = /^\s*(아빠|엄마|아들)\s*[·:\-]?\s*/;

/** 처음 한 번 실행: 접근 토큰을 만들고 실행 로그에 보여준다. 다시 실행하면 새 토큰으로 바뀐다. */
function setup() {
  var token = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('TOKEN', token);
  Logger.log('대시보드 설정 > 일정 > 접근 토큰 칸에 넣을 값: ' + token);
  var id = PropertiesService.getScriptProperties().getProperty('CALENDAR_ID');
  if (!id) Logger.log('CALENDAR_ID 스크립트 속성을 아직 넣지 않았습니다.');
  else if (!CalendarApp.getCalendarById(id)) Logger.log('CALENDAR_ID로 캘린더를 찾지 못했습니다: ' + id);
  else Logger.log('캘린더 확인 완료: ' + CalendarApp.getCalendarById(id).getName());
}

function doGet(e) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('TOKEN');
  var given = e && e.parameter ? e.parameter.token : '';
  if (!token || given !== token) return json_({ ok: false, error: 'unauthorized' });

  var days = Math.max(1, Math.min(45, parseInt((e.parameter && e.parameter.days) || '8', 10) || 8));
  var back = Math.max(0, Math.min(31, parseInt((e.parameter && e.parameter.back) || '0', 10) || 0));
  var cal = CalendarApp.getCalendarById(props.getProperty('CALENDAR_ID') || '');
  if (!cal) return json_({ ok: false, error: 'calendar not found' });

  var tz = Session.getScriptTimeZone();
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var start = new Date(today.getTime() - back * 86400000);
  var end = new Date(today.getTime() + days * 86400000);
  var aliases = {};
  try { aliases = JSON.parse(props.getProperty('ALIASES') || '{}'); } catch (err) { aliases = {}; }

  var owners = {};
  try { owners = JSON.parse(props.getProperty('OWNERS') || '{}'); } catch (err) { owners = {}; }

  var events = cal.getEvents(start, end).map(function (ev) {
    var raw = ev.getTitle() || '';
    var o = owner_(raw, owners), who = o.who;
    var title = o.title.trim() || '(제목 없음)';
    if (aliases[title]) title = aliases[title];
    var allDay = ev.isAllDayEvent();
    return {
      id: ev.getId().slice(0, 12),
      who: who,
      title: title.slice(0, 40),
      allDay: allDay,
      start: allDay ? Utilities.formatDate(ev.getAllDayStartDate(), tz, 'yyyy-MM-dd') : ev.getStartTime().toISOString(),
      end: allDay ? Utilities.formatDate(ev.getAllDayEndDate(), tz, 'yyyy-MM-dd') : ev.getEndTime().toISOString()
    };
  });

  var holidays = [];
  var hid = props.getProperty('HOLIDAY_CALENDAR_ID');
  if (hid) {
    try {
      var hc = CalendarApp.getCalendarById(hid);
      if (hc) {
        holidays = hc.getEvents(start, new Date(Math.max(end.getTime(), today.getTime() + 40 * 86400000))).map(function (ev) {
          return { date: Utilities.formatDate(ev.getAllDayStartDate ? ev.getAllDayStartDate() : ev.getStartTime(), tz, 'yyyy-MM-dd'), name: ev.getTitle() };
        });
      }
    } catch (err) { holidays = []; }
  }

  return json_({ ok: true, generatedAt: new Date().toISOString(), events: events, holidays: holidays });
}

function owner_(raw, owners) {
  var m = WHO_RE.exec(raw);
  if (m) return { who: m[1], title: raw.slice(m[0].length) };
  var keys = Object.keys(owners).filter(function (k) { return ['아빠', '엄마', '아들'].indexOf(owners[k]) >= 0; });
  for (var i = 0; i < keys.length; i++) {
    var esc = keys[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var pm = new RegExp('^\\s*' + esc + '\\s*[)\\]:：·]\\s*').exec(raw);
    if (pm) return { who: owners[keys[i]], title: raw.slice(pm[0].length) };
  }
  for (var j = 0; j < keys.length; j++) {
    if (keys[j].length >= 2 && raw.indexOf(keys[j]) >= 0) return { who: owners[keys[j]], title: raw };
  }
  return { who: '가족', title: raw };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
