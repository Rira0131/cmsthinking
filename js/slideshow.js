// ── 슬라이드쇼 ──
let _slides = [];
let _slideIdx = 0;
let _textbookImages = [];
let _textbookPanelOpen = false;

function startSlideshow(lessonId) {
  const l = getAllLessons().find(x => x.id === lessonId);
  if (!l) return;

  const acts = (l.activities || []).filter(a =>
    !['수업 목표','교과 연계','CMS과정 연계'].includes(a.name)
  );

  _slides = [];

  // 슬라이드 1: 타이틀 + 목표
  _slides.push({ type: 'title', lesson: l });

  // 슬라이드 2~: 활동별
  acts.forEach((a, i) => {
    _slides.push({ type: 'activity', act: a, num: i + 1, total: acts.length });
  });

  // 교재 이미지 세팅
  _textbookImages = l.textbook_images || [];
  _textbookPanelOpen = false;
  const bookBtn = document.getElementById('slide-book-btn');
  const panel = document.getElementById('textbook-panel');
  bookBtn.style.display = _textbookImages.length > 0 ? '' : 'none';
  bookBtn.classList.remove('active');
  panel.classList.remove('open');
  // 교재 이미지 패널 내용 채우기
  const tbList = document.getElementById('tb-imgs-list');
  tbList.innerHTML = '';
  if (_textbookImages.length === 0) {
    tbList.innerHTML = '<div class="tb-empty">등록된 교재 이미지가 없습니다</div>';
  } else {
    _textbookImages.forEach(src => {
      const wrap = document.createElement('div');
      wrap.className = 'tb-img-wrap';
      const img = document.createElement('img');
      img.src = src;
      img.onclick = () => openLightbox(src);
      wrap.appendChild(img);
      tbList.appendChild(wrap);
    });
  }

  document.getElementById('slide-lesson-title').textContent = l.title;
  _slideIdx = 0;
  _penStrokes.clear();
  togglePenMode(false);
  renderSlide();
  // [신규] 마지막에 사용한 테마(라이트/다크) 복원. 기본값은 라이트.
  applySlideshowTheme(localStorage.getItem('cms_slide_theme') || 'light');
  const ov = document.getElementById('slideshow-overlay');
  ov.classList.add('open');
  document.body.style.overflow = 'hidden';

  // [신규] 키 이벤트 수신을 위해 오버레이에 포커스 부여
  // 무선 프레젠터의 키 입력이 풀스크린/포커스 위치에 따라 누락되는 것을 방지
  ov.setAttribute('tabindex', '-1');
  setTimeout(() => ov.focus(), 60);
  // 오버레이가 화면에 올라온 뒤라야 캔버스 크기를 잴 수 있다
  requestAnimationFrame(() => { _penInit(); _penResize(); });

  // 전체화면 시도
  if (ov.requestFullscreen) ov.requestFullscreen().catch(() => {});
}

function applySlideshowTheme(theme) {
  const overlay = document.getElementById('slideshow-overlay');
  const btn = document.getElementById('slide-theme-btn');
  if (!overlay) return;
  if (theme === 'dark') {
    overlay.classList.add('theme-dark');
    if (btn) btn.textContent = '☀️ 라이트';
  } else {
    overlay.classList.remove('theme-dark');
    if (btn) btn.textContent = '🌙 다크';
  }
}

function toggleSlideshowTheme() {
  const overlay = document.getElementById('slideshow-overlay');
  const isDark = overlay.classList.contains('theme-dark');
  const next = isDark ? 'light' : 'dark';
  applySlideshowTheme(next);
  localStorage.setItem('cms_slide_theme', next);
}

function toggleTextbookPanel() {
  _textbookPanelOpen = !_textbookPanelOpen;
  const panel = document.getElementById('textbook-panel');
  const btn = document.getElementById('slide-book-btn');
  if (_textbookPanelOpen) {
    panel.classList.add('open');
    btn.classList.add('active');
  } else {
    panel.classList.remove('open');
    btn.classList.remove('active');
  }
}

function closeSlideshow() {
  closeSlideVideo();
  if (typeof closeSlideLightbox === 'function') closeSlideLightbox();
  _slideVideoIdx.clear();
  togglePenMode(false);
  _penStrokes.clear();
  _penRedraw();
  _lbStrokes.clear();
  document.getElementById('slideshow-overlay').classList.remove('open');
  document.getElementById('textbook-panel').classList.remove('open');
  document.getElementById('slide-book-btn').classList.remove('active');
  _textbookPanelOpen = false;
  document.body.style.overflow = '';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// ── 발표 중 영상 인라인 재생 ──
// 흐름: 활동 카드 도착 → 포인터 한 번 → 영상1 모달 → 한 번 더 → 영상2 모달 → ... → 다음 슬라이드
const _slideVideoIdx = new Map();   // slideIdx → 마지막에 본 video 번호 (-1 = 시작 전)
let _videoModalOpen = false;

function _imagesOnCurrentSlide() {
  const s = _slides[_slideIdx];
  if (!s || s.type !== 'activity') return [];
  return (s.act && s.act.images) || [];
}

// 슬라이드 카드가 화면보다 크면 transform:scale로 자동 축소해 한 화면에 맞춘다.
// 콘텐츠가 너무 길면 0.55까지만 축소(가독성 보호) 후 카드 내부 스크롤로 대체.
function _autofitSlideContent() {
  const area = document.getElementById('slide-area');
  if (!area) return;
  const content = area.querySelector('.slide-content');
  if (!content) return;
  // 변환 초기화 후 실제 크기 측정 (transform이 측정에 영향 주지 않게)
  content.style.transform = 'none';
  // 강제 reflow로 정확한 측정값 보장
  void content.offsetHeight;
  const aw = Math.max(0, area.clientWidth - 16);
  const ah = Math.max(0, area.clientHeight - 16);
  // scrollHeight/Width = 콘텐츠의 실제 크기
  const ch = content.scrollHeight;
  const cw = content.scrollWidth;
  let s = 1;
  if (ch > ah) s = Math.min(s, ah / ch);
  if (cw > aw) s = Math.min(s, aw / cw);
  if (s < 1) {
    if (s < 0.55) s = 0.55;   // 가독성 하한
    content.style.transform = `scale(${s})`;
    content.style.transformOrigin = 'center center';
  }
}

// 현재 라이트박스 인덱스를 썸네일 강조 표시에 반영
function _updateThumbHighlight() {
  const imgs = document.querySelectorAll('.slide-act-imgs img');
  imgs.forEach((img, i) => {
    img.classList.toggle('is-current', i === _slideLightboxIdx);
  });
}

// 활동 슬라이드에서 인덱스로 라이트박스 열기 (썸네일 클릭 또는 포인터에서 사용)
function openSlideImageAt(idx) {
  const imgs = _imagesOnCurrentSlide();
  if (idx < 0 || idx >= imgs.length) return;
  _slideLightboxIdx = idx;
  if (typeof openLightbox === 'function') openLightbox(imgs[idx]);
  _updateThumbHighlight();
}

// 라이트박스 영역 클릭 시 동작
//   슬라이드쇼 모드(이미지 시퀀스 중)에는 → 다음 이미지로 진행 (닫지 않음)
//   일반 모드에서는 → 닫기 (기존 동작 유지)
function onLightboxClick(e) {
  // X 버튼 클릭은 자체에서 stopPropagation으로 처리됨
  const overlay = document.getElementById('slideshow-overlay');
  const inSlideshow = overlay && overlay.classList.contains('open') && _slideLightboxIdx >= 0;
  if (inSlideshow) {
    if (typeof slideMove === 'function') slideMove(1);
  } else {
    closeSlideLightbox();
  }
}

// 라이트박스 닫고 슬라이드 시퀀스 상태 리셋
function closeSlideLightbox() {
  const lb = document.getElementById('img-lightbox');
  if (lb) lb.classList.remove('open');
  if (typeof toggleLightboxPen === 'function') toggleLightboxPen(false);
  _slideLightboxIdx = -1;
  _updateThumbHighlight();
}

// 유튜브/Vimeo URL → 임베드 URL. 변환 불가능한 URL은 null 반환.
// 교안 첨부파일 등 직접 재생 가능한 영상 파일 주소(mp4, webm 등)인지 확인
function _isDirectVideoUrl(url) {
  return /\.(mp4|m4v|webm|ogv|mov)(\?|#|$)/i.test(String(url || ''));
}

function _videoEmbedUrl(url) {
  if (!url) return null;
  // 영상 파일 주소는 그대로 반환 — openSlideVideo에서 <video>로 재생
  if (_isDirectVideoUrl(url)) return String(url);
  const ytMatch = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,15})/);
  if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1&rel=0&modestbranding=1`;
  const vmMatch = String(url).match(/vimeo\.com\/(\d+)/);
  if (vmMatch) return `https://player.vimeo.com/video/${vmMatch[1]}?autoplay=1`;
  return null;
}

// 현재 슬라이드의 모든 임베드 가능 URL 배열을 가져옴 (등록 순서)
function _embedUrlsOnCurrentSlide() {
  const s = _slides[_slideIdx];
  if (!s || s.type !== 'activity') return [];
  const links = (s.act && s.act.links) || [];
  return links.map(lk => _videoEmbedUrl(lk.url)).filter(Boolean);
}
// 하위 호환 — 첫 임베드 URL 반환
function _firstEmbeddableLinkOnCurrentSlide() {
  return _embedUrlsOnCurrentSlide()[0] || null;
}

// 영상 파일(mp4 등)을 재생할 <video> 요소. 처음 필요할 때 영상 모달 안에 만든다.
function _slideVideoEl() {
  let v = document.getElementById('slide-video-el');
  if (!v) {
    const iframe = document.getElementById('slide-video-iframe');
    if (!iframe) return null;
    v = document.createElement('video');
    v.id = 'slide-video-el';
    v.controls = true;
    v.playsInline = true;
    v.style.cssText = 'width:100%;height:100%;background:#000;display:none';
    iframe.parentNode.insertBefore(v, iframe);
  }
  return v;
}

function openSlideVideo(embedUrl) {
  const modal = document.getElementById('slide-video-modal');
  const iframe = document.getElementById('slide-video-iframe');
  if (!modal || !iframe) return;
  // 클릭으로 연 영상도 진행 순서에 반영 — 다음 키를 누르면 그다음 영상이 열리게
  const vidIdx = _embedUrlsOnCurrentSlide().indexOf(embedUrl);
  if (vidIdx >= 0) _slideVideoIdx.set(_slideIdx, vidIdx);
  if (_isDirectVideoUrl(embedUrl)) {
    // 영상 파일: iframe 대신 <video>로 재생
    const v = _slideVideoEl();
    iframe.src = '';
    iframe.style.display = 'none';
    v.style.display = 'block';
    v.src = embedUrl;
    v.muted = false;
    const p = v.play();
    // 브라우저가 소리 있는 자동 재생을 막으면 음소거로 다시 재생 (소리는 영상 컨트롤에서 켤 수 있음)
    if (p && p.catch) p.catch(() => { v.muted = true; v.play().catch(() => {}); });
  } else {
    const v = document.getElementById('slide-video-el');
    if (v) { v.pause(); v.removeAttribute('src'); v.load(); v.style.display = 'none'; }
    iframe.style.display = '';
    iframe.src = embedUrl;
  }
  modal.classList.add('open');
  _videoModalOpen = true;
}

function closeSlideVideo() {
  const modal = document.getElementById('slide-video-modal');
  const iframe = document.getElementById('slide-video-iframe');
  if (!modal || !iframe) return;
  iframe.src = '';   // 영상 즉시 정지
  const v = document.getElementById('slide-video-el');
  if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
  modal.classList.remove('open');
  _videoModalOpen = false;
}

function slideMove(dir) {
  // 발표 흐름: 슬라이드에 영상이 N개 있으면 포인터 누를 때마다 영상1 → 영상2 → ... → 다음 슬라이드.
  //   영상 없는 슬라이드는 한 번에 다음 슬라이드로 이동.
  const videos = _embedUrlsOnCurrentSlide();
  const curIdx = _slideVideoIdx.has(_slideIdx) ? _slideVideoIdx.get(_slideIdx) : -1;

  if (dir === 1) {
    // 다음에 보여줄 영상이 남아 있으면 → 그 영상 열기
    const nextIdx = curIdx + 1;
    if (nextIdx < videos.length) {
      if (_videoModalOpen) closeSlideVideo();
      openSlideVideo(videos[nextIdx]);
      _slideVideoIdx.set(_slideIdx, nextIdx);
      return;
    }
    // 더 이상 영상 없음 — 모달 열려 있으면 닫고, 다음 슬라이드로 진행
    if (_videoModalOpen) closeSlideVideo();
  }
  // 이전 키: 영상 모달 열려 있으면 닫기만 (슬라이드 이동 없음)
  if (dir === -1 && _videoModalOpen) {
    closeSlideVideo();
    return;
  }

  const next = _slideIdx + dir;
  if (next < 0 || next >= _slides.length) return;
  _slideIdx = next;
  renderSlide();
}

function renderSlide() {
  // [수정] 슬라이드 전환 시 라이트박스/영상 시퀀스 상태 리셋
  closeSlideLightbox();
  _slideLightboxIdx = -1;
  const s = _slides[_slideIdx];
  const total = _slides.length;
  const pct = total === 1 ? 100 : (_slideIdx / (total - 1)) * 100;

  document.getElementById('slide-counter').textContent = `${_slideIdx + 1} / ${total}`;
  document.getElementById('slide-progress-bar').style.width = pct + '%';
  document.getElementById('slide-prev').disabled = _slideIdx === 0;
  document.getElementById('slide-next').disabled = _slideIdx === total - 1;

  // 점 내비게이션
  const dotsEl = document.getElementById('slide-dots');
  dotsEl.innerHTML = _slides.map((_, i) =>
    `<div class="slide-dot${i === _slideIdx ? ' active' : ''}" onclick="jumpSlide(${i})"></div>`
  ).join('');

  // 슬라이드 내용
  let html = '';
  if (s.type === 'title') {
    const l = s.lesson;
    const slideBadge = l.lesson_type === '교과'
      ? `${l.gyogwa_grade ? `<span class="slide-badge" style="margin-right:6px">${escHtml(l.gyogwa_grade)}</span>` : ''}${l.gyogwa_unit ? `<span class="slide-badge" style="background:rgba(96,165,250,.25)">${escHtml(l.gyogwa_unit)}</span>` : ''}`
      : `<span class="slide-badge">${l.level || '사고력수학'}</span>`;
    html = `
      <div class="slide-title-card">
        <div>${slideBadge}</div>
        <h1>${escHtml(l.title)}</h1>
        ${l.objectives ? `<div class="slide-objectives"><strong style="color:#a5b4fc;display:block;margin-bottom:10px;font-size:14px">📎 수업 목표</strong>${escHtml(l.objectives)}</div>` : ''}
        ${l.teacher_objectives ? `<div class="slide-objectives" style="margin-top:12px"><strong style="color:#a5b4fc;display:block;margin-bottom:10px;font-size:14px">🎯 교사 목표</strong>${escHtml(l.teacher_objectives)}</div>` : ''}
        ${(l.links && l.links.length > 0) ? `<div class="slide-objectives" style="margin-top:12px"><strong style="color:#a5b4fc;display:block;margin-bottom:10px;font-size:14px">🔗 참고 링크</strong><div style="display:flex;flex-direction:column;gap:8px">${l.links.map(lk => `<a href="${lk.url}" target="_blank" rel="noopener noreferrer" style="color:#c7d2fe;text-decoration:underline;font-size:15px;word-break:break-all;transition:color .15s" onmouseover="this.style.color='#fff'" onmouseout="this.style.color='#c7d2fe'">${lk.label || lk.url}</a>`).join('')}</div></div>` : ''}
      </div>`;
  } else {
    const a = s.act;
    const hasImgs = a.images && a.images.length > 0;
    html = `
      <div class="slide-activity-card">
        <div class="slide-act-num">${s.num}</div>
        <div class="slide-act-title">${escHtml(a.name)}</div>
        ${a.time ? `<span class="slide-act-time">⏱ ${a.time}</span>` : ''}
        <div class="slide-act-body">
          <div>
            ${a.research ? `<div class="slide-act-research">${researchToDisplayHtml(a.research)}</div>` : '<div style="color:#64748b;font-style:italic">연구 내용 없음</div>'}
            ${a.prompts ? `<div class="slide-act-prompts"><span class="slide-act-prompts-label">💬 발문 · 주의사항</span>${researchToDisplayHtml(a.prompts)}</div>` : ''}
            <div class="slide-act-extras">
              ${a.workbook ? `<span class="slide-extra-tag">📖 워크북: ${escHtml(a.workbook)}</span>` : ''}
              ${a.materials ? `<span class="slide-extra-tag">🧩 준비물: ${escHtml(a.materials)}</span>` : ''}
            </div>
            ${(() => {
              const links = a.links || [];
              if (links.length === 0) return '';
              let html = '<div style="margin-top:14px;display:flex;flex-direction:column;gap:6px">';
              let videoCount = 0;
              links.forEach(lk => {
                const embedUrl = _videoEmbedUrl(lk.url);
                if (embedUrl) {
                  // 영상 — 클릭하면 즉시 재생, 또는 포인터 → 키로 순서대로 재생
                  videoCount++;
                  const hint = videoCount === 1 ? '클릭 또는 → 키' : '클릭하여 재생';
                  html += `<div class="slide-video-prompt" onclick="openSlideVideo(${JSON.stringify(embedUrl).replace(/"/g, '&quot;')})" style="cursor:pointer">▶️ <strong>영상 ${videoCount}</strong> · ${hint} <span style="opacity:.85;font-weight:400">— ${escHtml(lk.label || '영상')}</span></div>`;
                } else {
                  // 일반 외부 링크
                  html += `<a href="${lk.url}" target="_blank" rel="noopener noreferrer" style="color:var(--sl-accent);text-decoration:underline;font-size:14px;word-break:break-all">🔗 ${escHtml(lk.label || lk.url)}</a>`;
                }
              });
              html += '</div>';
              return html;
            })()}
          </div>
          ${hasImgs ? `<div class="slide-act-imgs ${a.images.length > 3 ? 'multi' : ''}">${a.images.map(src => `<img src="${src}" onclick="openLightbox('${src}')" title="클릭하면 크게 보기">`).join('')}</div>` : ''}
        </div>
      </div>`;
  }

  const areaEl = document.getElementById('slide-area');
  areaEl.innerHTML = html;
  _scheduleMathRender(areaEl);
  // [수정] transform 자동 축소 대신 슬라이드 영역에서 자연 스크롤 — 새 슬라이드는 항상 맨 위부터 보이게
  areaEl.scrollTop = 0;
  _penRedraw();
}

function jumpSlide(idx) {
  _slideIdx = idx;
  renderSlide();
}

// 키보드/리모컨 네비게이션
// 대부분의 무선 프레젠터(로지텍 R400/R500 등)는 화살표 또는 PageUp/PageDown를 보낸다.
// 일부 모델은 Tab/F5/Period 같은 다른 키를 보내기도 해서, 폭넓게 받는다.
// 또한 전체화면 모드에서 이벤트 누락을 방지하기 위해 window/document/overlay 세 곳 모두에 등록.
function _handleSlideshowKey(e) {
  // [수정] 같은 이벤트 객체에 플래그를 달아 중복 호출 방지.
  //   리스너를 window/document/overlay 3곳에 등록해 두었기 때문에 그대로 두면
  //   한 번 누를 때마다 3번 넘어가버린다. 첫 핸들러가 처리하면 나머지는 스킵.
  if (e._slideHandled) return;
  e._slideHandled = true;
  const overlay = document.getElementById('slideshow-overlay');
  if (!overlay || !overlay.classList.contains('open')) return;
  // 디버그: 어떤 키가 들어왔는지 화면 우상단에 잠깐 표시 (포인터 호환성 진단용)
  if (window._slideKeyDebug) {
    const dbg = document.getElementById('slide-key-debug');
    if (dbg) {
      dbg.textContent = `key="${e.key}" code="${e.code}" keyCode=${e.keyCode}`;
      dbg.style.opacity = '1';
      clearTimeout(window._slideKeyDebugTimer);
      window._slideKeyDebugTimer = setTimeout(() => { dbg.style.opacity = '0'; }, 1800);
    }
  }
  const k = e.key;
  // 펜 토글 — P 단독은 이미 '이전 슬라이드'(무선 포인터 호환)라서 Shift+P를 쓴다
  if (e.shiftKey && (k === 'P' || k === 'p')) { e.preventDefault(); togglePenMode(); return; }
  // 다음 (포인터 forward 버튼이 보낼 가능성이 있는 모든 키)
  const nextKeys = ['ArrowRight','ArrowDown',' ','PageDown','Enter','Tab','MediaTrackNext','N','n'];
  // 이전 (포인터 back 버튼)
  const prevKeys = ['ArrowLeft','ArrowUp','PageUp','Backspace','MediaTrackPrevious','P','p'];
  if (nextKeys.indexOf(k) >= 0) { e.preventDefault(); slideMove(1); return; }
  if (prevKeys.indexOf(k) >= 0) { e.preventDefault(); slideMove(-1); return; }
  if (k === 'Home') { e.preventDefault(); _slideIdx = 0; renderSlide(); return; }
  if (k === 'End')  { e.preventDefault(); _slideIdx = _slides.length - 1; renderSlide(); return; }
  // [신규] 0 키: 이미지 라이트박스 시퀀스 건너뛰기 (현재 슬라이드의 이미지를 다 본 것으로 처리)
  //   라이트박스 열려 있으면 닫고, 다음 키 입력은 영상 / 다음 슬라이드로 자연스럽게 진행됨.
  if (k === '0') {
    e.preventDefault();
    if (_slideLightboxIdx >= 0) closeSlideLightbox();
    _imagesConsumedSlides.add(_slideIdx);
    return;
  }
  if (k === 'Escape' || k === 'F5') {
    // 영상 모달이 열려 있으면 그것부터 닫기 — 슬라이드쇼는 유지
    if (_videoModalOpen) { e.preventDefault(); closeSlideVideo(); return; }
    closeSlideshow();
    return;
  }
}
// 세 군데 모두에 등록 — 풀스크린/포커스 이슈로 한쪽이 누락돼도 다른 쪽이 받음.
window.addEventListener('keydown', _handleSlideshowKey, true);    // capture
document.addEventListener('keydown', _handleSlideshowKey);
document.getElementById('slideshow-overlay').addEventListener('keydown', _handleSlideshowKey);

// 디버그 모드 토글: 콘솔에서 toggleSlideKeyDebug() 또는 발표 모드 중 Shift+D
window.toggleSlideKeyDebug = function() {
  window._slideKeyDebug = !window._slideKeyDebug;
  console.log('Slide key debug:', window._slideKeyDebug);
};
document.addEventListener('keydown', e => {
  if (e.shiftKey && (e.key === 'D' || e.key === 'd')) {
    const overlay = document.getElementById('slideshow-overlay');
    if (overlay && overlay.classList.contains('open')) {
      window.toggleSlideKeyDebug();
    }
  }
});

function openLightbox(src) {
  const lb = document.getElementById('img-lightbox');
  // 전체화면 중이면 라이트박스를 전체화면 요소 안으로 이동 (슬라이드쇼 위에 표시)
  if (document.fullscreenElement) {
    document.fullscreenElement.appendChild(lb);
  } else {
    document.body.appendChild(lb);
  }
  document.getElementById('img-lightbox-img').src = src;
  lb.classList.add('open');
  _lbSrc = src;
  _lbInit();
  _lbResize();                        // 즉시 — 이전 이미지의 필기가 남지 않도록
  requestAnimationFrame(_lbResize);   // 레이아웃이 잡힌 뒤 한 번 더 (이미지 크기 확정)
}

// 라이트박스 배경 클릭 — 펜 사용 중에는 닫히지 않게 한다
function onLightboxBgClick(e) {
  if (_lbPenOn) return;
  closeSlideLightbox();
}

// ── 확대 화면(라이트박스) 판서 ──
// 교재 이미지를 크게 띄워놓고 그 위에 푸는 흐름을 위해, 슬라이드 판서와 별도로 둔다.
// 좌표는 '표시된 이미지 기준 비율(0~1)'로 저장해, 창 크기가 바뀌어도 그림 위 같은 자리에 남는다.
let _lbPenOn = false;
let _lbErasing = false;
let _lbColor = '#EF4444';
let _lbWidth = 4;
const _LB_ERASER_WIDTH = 28;
let _lbSrc = '';
const _lbStrokes = new Map();   // 이미지 src → [{color,wNorm,erase,pts:[{nx,ny}]}]
let _lbCur = null;

function _lbImgRect() {
  const img = document.getElementById('img-lightbox-img');
  return img ? img.getBoundingClientRect() : null;
}

function _lbResize() {
  const canvas = document.getElementById('lb-pen-canvas');
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  _lbRedraw();
}

function _lbRedraw() {
  const canvas = document.getElementById('lb-pen-canvas');
  const r = _lbImgRect();
  if (!canvas || !r) return;
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  (_lbStrokes.get(_lbSrc) || []).forEach(s => {
    if (!s.pts.length) return;
    ctx.save();
    ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(1, s.wNorm * r.width);
    ctx.beginPath();
    const p0 = s.pts[0];
    ctx.moveTo(r.left + p0.nx * r.width, r.top + p0.ny * r.height);
    if (s.pts.length === 1) ctx.lineTo(r.left + p0.nx * r.width + 0.1, r.top + p0.ny * r.height);
    else for (let i = 1; i < s.pts.length; i++) {
      ctx.lineTo(r.left + s.pts[i].nx * r.width, r.top + s.pts[i].ny * r.height);
    }
    ctx.stroke();
    ctx.restore();
  });
}

function _lbInit() {
  const canvas = document.getElementById('lb-pen-canvas');
  const img = document.getElementById('img-lightbox-img');
  if (!canvas || !img || canvas._lbReady) return;
  canvas._lbReady = true;

  const pt = e => {
    const r = _lbImgRect();
    return { nx: (e.clientX - r.left) / r.width, ny: (e.clientY - r.top) / r.height };
  };

  canvas.addEventListener('pointerdown', e => {
    if (!_lbPenOn) return;
    e.preventDefault();
    const r = _lbImgRect();
    if (!r || !r.width) return;
    try { canvas.setPointerCapture(e.pointerId); } catch(_) {}
    _lbCur = {
      color: _lbColor,
      wNorm: (_lbErasing ? _LB_ERASER_WIDTH : _lbWidth) / r.width,
      erase: _lbErasing,
      pts: [pt(e)]
    };
    const arr = _lbStrokes.get(_lbSrc) || [];
    arr.push(_lbCur);
    _lbStrokes.set(_lbSrc, arr);
    _lbRedraw();
  });

  canvas.addEventListener('pointermove', e => {
    if (!_lbPenOn || !_lbCur) return;
    e.preventDefault();
    const r = _lbImgRect();
    const prev = _lbCur.pts[_lbCur.pts.length - 1];
    const p = pt(e);
    _lbCur.pts.push(p);
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = _lbCur.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = _lbCur.color;
    ctx.lineWidth = Math.max(1, _lbCur.wNorm * r.width);
    ctx.beginPath();
    ctx.moveTo(r.left + prev.nx * r.width, r.top + prev.ny * r.height);
    ctx.lineTo(r.left + p.nx * r.width, r.top + p.ny * r.height);
    ctx.stroke();
    ctx.restore();
  });

  const end = e => {
    if (!_lbCur) return;
    _lbCur = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch(_) {}
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  // 이미지가 바뀌거나 늦게 로드되면 표시 크기가 달라지므로 다시 그린다
  img.addEventListener('load', () => { _lbResize(); requestAnimationFrame(_lbResize); });
  window.addEventListener('resize', _lbResize);
}

function toggleLightboxPen(force) {
  const lb = document.getElementById('img-lightbox');
  if (!lb) return;
  _lbPenOn = (typeof force === 'boolean') ? force : !_lbPenOn;
  lb.classList.toggle('pen-on', _lbPenOn);
  document.getElementById('lb-pen-btn')?.classList.toggle('active', _lbPenOn);
  if (_lbPenOn) { _lbInit(); _lbResize(); }
  else {
    _lbErasing = false;
    document.getElementById('lb-eraser')?.classList.remove('active');
  }
}

function setLbPenColor(color, btn) {
  _lbColor = color;
  _lbErasing = false;
  document.getElementById('lb-eraser')?.classList.remove('active');
  document.querySelectorAll('.lb-pen-tools .pen-color').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
}

function setLbPenWidth(w, btn) {
  _lbWidth = w;
  document.querySelectorAll('.lb-pen-tools .pen-width').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
}

function toggleLbEraser() {
  _lbErasing = !_lbErasing;
  document.getElementById('lb-eraser')?.classList.toggle('active', _lbErasing);
}

function clearLbPen() {
  _lbStrokes.delete(_lbSrc);
  _lbRedraw();
}

// ── 발표 중 펜 필기 ──
// 슬라이드 위에 투명 캔버스를 얹어 판서한다. 펜을 끄면 캔버스의 pointer-events가 꺼져
// 이미지 확대·영상 재생 같은 기존 클릭 동작이 그대로 살아있고, 그려둔 필기는 화면에 남는다.
// 좌표는 화면이 아니라 '콘텐츠 기준'(스크롤 포함)으로 저장해 스크롤해도 필기가 내용을 따라간다.
let _penOn = false;
let _penErasing = false;
let _penColor = '#EF4444';
let _penWidth = 4;               // 얇게 2 / 보통 4 / 굵게 9
const _PEN_ERASER_WIDTH = 28;
const _penStrokes = new Map();   // slideIdx → [{color,width,erase,pts:[{x,y}]}]
let _penCur = null;

function _penCanvasEl() { return document.getElementById('slide-pen-canvas'); }

function _penResize() {
  const canvas = _penCanvasEl();
  const area = document.getElementById('slide-area');
  if (!canvas || !area) return;
  const w = area.clientWidth, h = area.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  _penRedraw();
}

function _penRedraw() {
  const canvas = _penCanvasEl();
  const area = document.getElementById('slide-area');
  if (!canvas || !area) return;
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  const strokes = _penStrokes.get(_slideIdx) || [];
  const off = area.scrollTop;
  strokes.forEach(s => {
    if (!s.pts.length) return;
    ctx.save();
    ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.beginPath();
    ctx.moveTo(s.pts[0].x, s.pts[0].y - off);
    if (s.pts.length === 1) ctx.lineTo(s.pts[0].x + 0.1, s.pts[0].y - off);
    else for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y - off);
    ctx.stroke();
    ctx.restore();
  });
}

function _penPoint(e) {
  const canvas = _penCanvasEl();
  const area = document.getElementById('slide-area');
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top + area.scrollTop };
}

function _penInit() {
  const canvas = _penCanvasEl();
  const area = document.getElementById('slide-area');
  if (!canvas || !area || canvas._penReady) return;
  canvas._penReady = true;

  canvas.addEventListener('pointerdown', e => {
    if (!_penOn) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch(_) {}
    _penCur = {
      color: _penColor,
      width: _penErasing ? _PEN_ERASER_WIDTH : _penWidth,
      erase: _penErasing,
      pts: [_penPoint(e)]
    };
    const arr = _penStrokes.get(_slideIdx) || [];
    arr.push(_penCur);
    _penStrokes.set(_slideIdx, arr);
    _penRedraw();
  });

  canvas.addEventListener('pointermove', e => {
    if (!_penOn || !_penCur) return;
    e.preventDefault();
    const prev = _penCur.pts[_penCur.pts.length - 1];
    const p = _penPoint(e);
    _penCur.pts.push(p);
    // 새로 그어진 구간만 덧그린다 (매 프레임 전체 재렌더 방지)
    const ctx = canvas.getContext('2d');
    const off = area.scrollTop;
    ctx.save();
    ctx.globalCompositeOperation = _penCur.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = _penCur.color;
    ctx.lineWidth = _penCur.width;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y - off);
    ctx.lineTo(p.x, p.y - off);
    ctx.stroke();
    ctx.restore();
  });

  const endStroke = e => {
    if (!_penCur) return;
    _penCur = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch(_) {}
  };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  area.addEventListener('scroll', _penRedraw);
  // 교재 패널 토글·전체화면 전환·창 크기 변경 모두 여기서 흡수
  if (window.ResizeObserver) new ResizeObserver(() => _penResize()).observe(area);
}

function togglePenMode(force) {
  const overlay = document.getElementById('slideshow-overlay');
  if (!overlay) return;
  _penOn = (typeof force === 'boolean') ? force : !_penOn;
  overlay.classList.toggle('pen-on', _penOn);
  document.getElementById('slide-pen-btn')?.classList.toggle('active', _penOn);
  if (_penOn) {
    _penInit();
    _penResize();
  } else {
    _penErasing = false;
    document.getElementById('slide-pen-eraser')?.classList.remove('active');
  }
}

function setPenColor(color, btn) {
  _penColor = color;
  _penErasing = false;
  document.getElementById('slide-pen-eraser')?.classList.remove('active');
  document.querySelectorAll('.slide-pen-tools .pen-color').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
}

function setPenWidth(w, btn) {
  _penWidth = w;
  document.querySelectorAll('.slide-pen-tools .pen-width').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
}

function togglePenEraser() {
  _penErasing = !_penErasing;
  document.getElementById('slide-pen-eraser')?.classList.toggle('active', _penErasing);
}

function clearPenSlide() {
  _penStrokes.delete(_slideIdx);
  _penRedraw();
}

// ── 전역 Ctrl+V 이미지 붙여넣기 ──
document.addEventListener('paste', function(e) {
  // 교재 이미지 붙여넣기 모드가 활성화된 경우 활동 이미지에는 추가하지 않음
  if (_textbookPasteActive) return;

  const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
  if (!items) return;
  let imgItem = null;
  for (const item of items) {
    if (item.type.startsWith('image/')) { imgItem = item; break; }
  }
  if (!imgItem) return;

  // 활동 편집기가 열려 있는지 확인
  const editors = document.querySelectorAll('.activity-editor');
  if (editors.length === 0) return;

  // 우선순위: ① 현재 포커스된 편집기 → ② 최근 클릭된 이미지 영역 → ③ 마지막 편집기
  let actEditor = document.activeElement?.closest?.('.activity-editor');
  if (!actEditor && _activeActId) {
    actEditor = document.getElementById('act-' + _activeActId);
  }
  if (!actEditor) actEditor = editors[editors.length - 1];

  const actId = actEditor.id.replace('act-', '');
  addImgToActivity(actId, imgItem.getAsFile());

  // 붙여넣기 피드백
  const zone = document.getElementById('img-zone-'+actId);
  if (zone) {
    const origContent = zone.innerHTML;
    zone.classList.add('paste-flash');
    zone.innerHTML = '✅ 이미지가 붙여넣어졌습니다!';
    setTimeout(() => {
      zone.classList.remove('paste-flash');
      zone.innerHTML = origContent;
    }, 1500);
  }
  e.preventDefault();
});
