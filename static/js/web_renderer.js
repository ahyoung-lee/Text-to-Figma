// 전역 변수로 현재 생성된 Figma UI JSON 저장
window.currentFigmaJSON = null;

document.addEventListener("DOMContentLoaded", () => {
    // DOM 요소 캐싱
    const uploadForm = document.getElementById("uploadForm");
    const refImageInput = document.getElementById("refImage");
    const fileDropZone = document.getElementById("fileDropZone");
    const refUrlInput = document.getElementById("refUrl");
    const btnRegister = document.getElementById("btnRegister");
    const uploadStatus = document.getElementById("uploadStatus");

    const userPromptInput = document.getElementById("userPrompt");
    const chkUsePrevious = document.getElementById("chkUsePrevious");
    const btnRequest = document.getElementById("btnRequest");
    const btnReset = document.getElementById("btnReset");

    const statusBadge = document.getElementById("statusBadge");
    const previewViewport = document.getElementById("previewViewport");
    const loadingOverlay = document.getElementById("loadingOverlay");
    
    const errorBanner = document.getElementById("errorBanner");
    const errorMsg = document.getElementById("errorMsg");
    const btnErrorClose = document.getElementById("btnErrorClose");

    const btnSaveFigma = document.getElementById("btnSaveFigma");
    const figmaStatus = document.getElementById("figmaStatus");

    // 1. 이미지 업로드 드롭 존 인터랙션
    fileDropZone.addEventListener("click", () => refImageInput.click());

    refImageInput.addEventListener("change", (e) => {
        if (e.target.files.length > 0) {
            fileDropZone.querySelector(".file-name-text").textContent = e.target.files[0].name;
            fileDropZone.style.borderColor = "var(--color-primary)";
            fileDropZone.style.backgroundColor = "#FFF5F6";
        }
    });

    // 드래그 앤 드롭 이벤트
    ["dragenter", "dragover"].forEach(eventName => {
        fileDropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            fileDropZone.style.borderColor = "var(--color-primary)";
            fileDropZone.style.backgroundColor = "#FFF5F6";
        }, false);
    });

    ["dragleave", "drop"].forEach(eventName => {
        fileDropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            if (eventName === "dragleave" && !refImageInput.files.length) {
                fileDropZone.style.borderColor = "var(--color-border)";
                fileDropZone.style.backgroundColor = "var(--bg-secondary)";
            }
        }, false);
    });

    fileDropZone.addEventListener("drop", (e) => {
        const dt = e.dataTransfer;
        const files = dt.files;
        if (files.length > 0) {
            refImageInput.files = files;
            fileDropZone.querySelector(".file-name-text").textContent = files[0].name;
        }
    });

    // 2. 레퍼런스 등록 API 통신
    uploadForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        
        const formData = new FormData();
        if (refImageInput.files.length > 0) {
            formData.append("image", refImageInput.files[0]);
        }
        
        const urlText = refUrlInput.value.strip ? refUrlInput.value.strip() : refUrlInput.value;
        formData.append("url_text", urlText);

        if (refImageInput.files.length === 0 && (!urlText || urlText.trim() === "")) {
            showUploadStatus("등록할 파일이나 텍스트를 입력해 주세요.", "error");
            return;
        }

        btnRegister.disabled = true;
        showUploadStatus("레퍼런스를 등록하는 중...", "idle");

        try {
            const response = await fetch("/api/upload", {
                method: "POST",
                body: formData
            });

            const result = await response.json();
            if (response.ok && result.status === "success") {
                showUploadStatus("레퍼런스가 성공적으로 저장되었습니다! ( referzip/ )", "success");
            } else {
                showUploadStatus(result.message || "등록 중 오류가 발생했습니다.", "error");
            }
        } catch (err) {
            showUploadStatus("서버 연결에 실패했습니다. 로컬 서버 상태를 확인해 주세요.", "error");
            console.error(err);
        } finally {
            btnRegister.disabled = false;
        }
    });

    // 3. UI 생성 요청 API 통신
    btnRequest.addEventListener("click", async () => {
        const userPrompt = userPromptInput.value.trim();
        const usePrevious = chkUsePrevious.checked;

        // UI 상태 변경
        setLoadingState(true);
        hideError();

        try {
            const response = await fetch("/api/generate", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    user_prompt: userPrompt,
                    use_previous: usePrevious
                })
            });

            const result = await response.json();
            
            if (response.ok && result.status === "success") {
                window.currentFigmaJSON = result.data;
                renderUIPreview(result.data);
                setStatusBadge("success", "SUCCESS");
                btnSaveFigma.disabled = false;
                figmaStatus.textContent = "";
            } else {
                throw new Error(result.message || "디자인 생성 오류");
            }
        } catch (err) {
            console.error(err);
            setStatusBadge("idle", "ERROR");
            showError(err.message || "레이아웃 파싱에 실패했습니다. 입력 양식 및 .env 키를 확인해 주세요.");
            btnSaveFigma.disabled = true;
        } finally {
            setLoadingState(false);
        }
    });

    // 4. 상태 초기화
    btnReset.addEventListener("click", async () => {
        if (!confirm("디자인 세션 히스토리와 레퍼런스 에셋을 전부 초기화하시겠습니까?")) {
            return;
        }
        
        try {
            const response = await fetch("/api/clear-state", {
                method: "POST"
            });
            if (response.ok) {
                window.currentFigmaJSON = null;
                userPromptInput.value = "";
                refUrlInput.value = "";
                refImageInput.value = "";
                fileDropZone.querySelector(".file-name-text").textContent = "이미지 파일을 여기에 드롭하거나 클릭하세요.";
                fileDropZone.style.borderColor = "var(--color-border)";
                fileDropZone.style.backgroundColor = "var(--bg-secondary)";
                
                // 프리뷰 영역 초기화
                previewViewport.innerHTML = `
                    <div class="empty-state">
                        <div class="empty-icon">🎨</div>
                        <h3>생성된 UI가 없습니다.</h3>
                        <p>좌측 제어 섹션에서 레퍼런스를 등록하고 생성 요청 버튼을 누르면 실시간으로 시각화된 디자인 컴포넌트가 이곳에 렌더링됩니다.</p>
                    </div>
                `;
                btnSaveFigma.disabled = true;
                figmaStatus.textContent = "";
                showUploadStatus("상태가 성공적으로 초기화되었습니다.", "success");
                setStatusBadge("idle", "IDLE");
            }
        } catch (err) {
            console.error(err);
            alert("초기화 처리 중 서버 에러가 발생했습니다.");
        }
    });

    // 에러 배너 닫기
    btnErrorClose.addEventListener("click", hideError);

    // 도움말 유틸리티
    function showUploadStatus(msg, type) {
        uploadStatus.textContent = msg;
        uploadStatus.className = "status-msg " + (type === "success" ? "success" : type === "error" ? "error" : "");
    }

    function setLoadingState(isLoading) {
        if (isLoading) {
            loadingOverlay.classList.add("active");
            setStatusBadge("loading", "GENERATING");
        } else {
            loadingOverlay.classList.remove("active");
        }
    }

    function setStatusBadge(type, text) {
        statusBadge.className = `status-badge ${type}`;
        statusBadge.textContent = text;
    }

    function showError(msg) {
        errorMsg.textContent = msg;
        errorBanner.classList.add("active");
    }

    function hideError() {
        errorBanner.classList.remove("active");
    }
});

/**
 * Figma UI JSON 스펙을 기반으로 HTML 컴포넌트를 생성하여 우측 뷰포트에 그립니다.
 */
function renderUIPreview(jsonData) {
    const viewport = document.getElementById("previewViewport");
    viewport.innerHTML = ""; // 기존 내용 비우기

    if (!jsonData) return;

    // 루트 프레임 생성
    const rootElement = createDOMNode(jsonData, null);
    
    // 루트 요소에 viewport를 꽉 채우도록 설정 또는 반응형 적용
    rootElement.style.maxWidth = "100%";
    rootElement.style.margin = "0 auto";
    rootElement.style.boxShadow = "0 8px 30px rgba(0,0,0,0.08)";
    
    viewport.appendChild(rootElement);
}

/**
 * 피그마 JSON 노드를 브라우저 DOM 노드로 변환합니다.
 */
function createDOMNode(node, parentNode = null) {
    if (!node) return null;

    let el;
    const type = node.type;
    const style = node.style || {};

    if (type === "FRAME") {
        el = document.createElement("div");
        el.className = "preview-frame";
        
        // 오토레이아웃 (layoutMode) 적용
        if (style.layoutMode === "VERTICAL") {
            el.style.display = "flex";
            el.style.flexDirection = "column";
        } else if (style.layoutMode === "HORIZONTAL") {
            el.style.display = "flex";
            el.style.flexDirection = "row";
        } else {
            el.style.display = "block";
            el.style.position = "relative";
        }

        // 패딩 설정
        if (style.paddingTop !== undefined) el.style.paddingTop = `${style.paddingTop}px`;
        if (style.paddingBottom !== undefined) el.style.paddingBottom = `${style.paddingBottom}px`;
        if (style.paddingLeft !== undefined) el.style.paddingLeft = `${style.paddingLeft}px`;
        if (style.paddingRight !== undefined) el.style.paddingRight = `${style.paddingRight}px`;
        
        // 정렬 속성 매핑
        if (style.justifyContent) {
            const jcMap = {
                "START": "flex-start",
                "CENTER": "center",
                "END": "flex-end",
                "SPACE_BETWEEN": "space-between"
            };
            el.style.justifyContent = jcMap[style.justifyContent] || style.justifyContent;
        }
        
        if (style.alignItems) {
            const aiMap = {
                "START": "flex-start",
                "CENTER": "center",
                "END": "flex-end"
            };
            el.style.alignItems = aiMap[style.alignItems] || style.alignItems;
        }

        // 간격 (Gap)
        if (style.itemSpacing !== undefined && (style.layoutMode === "VERTICAL" || style.layoutMode === "HORIZONTAL")) {
            el.style.gap = `${style.itemSpacing}px`;
        }

        // 자식 렌더링
        if (node.children && Array.isArray(node.children)) {
            node.children.forEach(child => {
                const childEl = createDOMNode(child, node);
                if (childEl) {
                    el.appendChild(childEl);
                }
            });
        }

    } else if (type === "RECTANGLE") {
        el = document.createElement("div");
        el.className = "preview-rectangle";

    } else if (type === "TEXT") {
        el = document.createElement("div");
        el.className = "preview-text";
        el.textContent = node.characters || "";
        
        // 텍스트 스타일링
        if (style.fontSize !== undefined) el.style.fontSize = `${style.fontSize}px`;
        if (style.fontWeight) {
            if (style.fontWeight === "bold") el.style.fontWeight = "700";
            else if (style.fontWeight === "medium") el.style.fontWeight = "500";
            else if (style.fontWeight === "light") el.style.fontWeight = "300";
            else el.style.fontWeight = style.fontWeight;
        }
        if (style.color) el.style.color = style.color;
        
        // 텍스트는 내부 요소이므로 라인 높이 및 미세 정렬 조정
        el.style.lineHeight = "1.4";
        el.style.whiteSpace = "pre-wrap";
    }

    // 공통 스타일링 (너비/높이/배경색/보더)
    if (el) {
        // 백그라운드 색상
        if (style.backgroundColor) {
            el.style.backgroundColor = style.backgroundColor;
        }

        // 보더 라운드
        if (style.borderRadius !== undefined) {
            el.style.borderRadius = `${style.borderRadius}px`;
        }

        // 보더 선 두께와 색상
        if (style.borderWidth !== undefined) {
            el.style.borderStyle = "solid";
            el.style.borderWidth = `${style.borderWidth}px`;
            el.style.borderColor = style.borderColor || "transparent";
        }

        // 부모의 layoutMode가 NONE(절대 좌표계)일 경우 절대 위치 할당
        if (parentNode && parentNode.style && parentNode.style.layoutMode === "NONE") {
            el.style.position = "absolute";
            el.style.left = `${style.x || 0}px`;
            el.style.top = `${style.y || 0}px`;
        }

        // 크기(width, height) 할당
        if (style.width !== undefined) {
            if (style.width === "FILL") {
                el.style.flex = "1";
                el.style.width = "100%";
            } else if (style.width === "HUG") {
                el.style.width = "auto";
            } else {
                el.style.width = `${style.width}px`;
            }
        }

        if (style.height !== undefined) {
            if (style.height === "FILL") {
                el.style.flex = "1";
                el.style.height = "100%";
            } else if (style.height === "HUG") {
                el.style.height = "auto";
            } else {
                el.style.height = `${style.height}px`;
            }
        }
    }

    return el;
}
