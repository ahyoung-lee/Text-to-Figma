document.addEventListener("DOMContentLoaded", () => {
    const btnSaveFigma = document.getElementById("btnSaveFigma");
    const figmaStatus = document.getElementById("figmaStatus");

    btnSaveFigma.addEventListener("click", () => {
        const layoutData = window.currentFigmaJSON;
        if (!layoutData) {
            showFigmaStatus("복사할 디자인 데이터가 존재하지 않습니다.", "error");
            return;
        }

        try {
            // 1. 레이아웃 엔진 가동 (가상 가로/세로 오프셋 및 HUG/FILL 조건 연산)
            solveSize(layoutData, 1200, 800);
            solvePosition(layoutData, 0, 0);

            // 2. SVG XML 코드 생성
            const svgContent = generateSVG(layoutData);
            
            // 3. 브라우저 클립보드 API로 주입 (text/plain 및 image/svg+xml 형태 동시 지원 시도)
            copyToClipboard(svgContent);

        } catch (err) {
            console.error("Figma 클리퍼 연산 오류:", err);
            showFigmaStatus("클립보드 주입 실패: " + err.message, "error");
        }
    });

    function showFigmaStatus(msg, type) {
        figmaStatus.textContent = msg;
        figmaStatus.className = "status-msg " + (type === "success" ? "success success-glow" : "error");
        
        // 4초 후 상태 메시지 자동 제거
        setTimeout(() => {
            figmaStatus.textContent = "";
        }, 4000);
    }

    /**
     * 클립보드에 SVG 텍스트를 주입합니다.
     */
    async function copyToClipboard(svgText) {
        try {
            // ClipboardItem API를 지원하는 최신 브라우저의 경우 HTML과 PlainText로 동시에 전달하여
            // Figma 및 기타 애플리케이션의 붙여넣기 인식 확률을 최대화합니다.
            if (navigator.clipboard && window.ClipboardItem) {
                const textBlob = new Blob([svgText], { type: "text/plain" });
                // HTML 래퍼를 제공하여 피그마가 복사 형식임을 인지하도록 돕습니다.
                const htmlBlob = new Blob([`<!--StartFragment-->${svgText}<!--EndFragment-->`], { type: "text/html" });
                
                const clipboardItem = new ClipboardItem({
                    "text/plain": textBlob,
                    "text/html": htmlBlob
                });
                
                await navigator.clipboard.write([clipboardItem]);
            } else {
                // 폴백: 표준 writeText API 사용
                await navigator.clipboard.writeText(svgText);
            }
            
            showFigmaStatus("📋 피그마용 벡터 데이터 복사 완료! 피그마에서 Ctrl+V를 누르세요.", "success");
        } catch (err) {
            // 최후의 수단 폴백: 텍스트 직접 복사
            try {
                await navigator.clipboard.writeText(svgText);
                showFigmaStatus("📋 복사 완료 (텍스트 모드)! 피그마에서 Ctrl+V로 붙여넣으세요.", "success");
            } catch (innerErr) {
                console.error("클립보드 에러:", innerErr);
                showFigmaStatus("클립보드 권한이 거부되었습니다. 주소창 보안 설정을 확인하세요.", "error");
            }
        }
    }

    /**
     * 레이아웃 가로/세로 크기 결정 (Pass 1)
     */
    function solveSize(node, parentWidth = 1200, parentHeight = 800) {
        if (!node) return;

        const style = node.style || {};
        const type = node.type;
        
        let w = style.width;
        let h = style.height;

        // TEXT 노드 크기 근사 계산
        if (type === "TEXT") {
            const charCount = (node.characters || "").length;
            const fontSize = style.fontSize || 14;
            
            if (w === undefined || w === "HUG" || w === "FILL") {
                // 임의의 폰트 가로 폭 근사
                node.computedWidth = Math.min(charCount * fontSize * 0.55 + 10, parentWidth - 40);
            } else {
                node.computedWidth = Number(w);
            }
            
            if (h === undefined || h === "HUG" || h === "FILL") {
                node.computedHeight = fontSize * 1.4;
            } else {
                node.computedHeight = Number(h);
            }
            return;
        }

        // RECTANGLE 노드
        if (type === "RECTANGLE") {
            node.computedWidth = (typeof w === "number") ? w : 100;
            node.computedHeight = (typeof h === "number") ? h : 100;
            return;
        }

        // FRAME 노드
        if (type === "FRAME") {
            const mode = style.layoutMode || "NONE";
            const spacing = style.itemSpacing || 0;
            const pTop = style.paddingTop || 0;
            const pBottom = style.paddingBottom || 0;
            const pLeft = style.paddingLeft || 0;
            const pRight = style.paddingRight || 0;

            // 자식의 크기 먼저 재귀적으로 결정
            if (node.children && node.children.length > 0) {
                // 임시로 부모 크기 전달
                const innerPW = (typeof w === "number") ? w : parentWidth;
                const innerPH = (typeof h === "number") ? h : parentHeight;
                
                node.children.forEach(child => {
                    solveSize(child, innerPW - pLeft - pRight, innerPH - pTop - pBottom);
                });
            }

            // 가로 크기 결정
            if (typeof w === "number") {
                node.computedWidth = w;
            } else if (w === "FILL") {
                node.computedWidth = parentWidth;
            } else { // HUG 또는 미지정
                if (node.children && node.children.length > 0) {
                    if (mode === "HORIZONTAL") {
                        let total = pLeft + pRight;
                        node.children.forEach((child, idx) => {
                            total += child.computedWidth;
                            if (idx < node.children.length - 1) total += spacing;
                        });
                        node.computedWidth = total;
                    } else if (mode === "VERTICAL") {
                        let max = 0;
                        node.children.forEach(child => {
                            if (child.computedWidth > max) max = child.computedWidth;
                        });
                        node.computedWidth = max + pLeft + pRight;
                    } else { // NONE
                        let max = 0;
                        node.children.forEach(child => {
                            const edge = (child.style.x || 0) + child.computedWidth;
                            if (edge > max) max = edge;
                        });
                        node.computedWidth = max + pLeft + pRight;
                    }
                } else {
                    node.computedWidth = 150; // 기본 패딩
                }
            }

            // 세로 크기 결정
            if (typeof h === "number") {
                node.computedHeight = h;
            } else if (h === "FILL") {
                node.computedHeight = parentHeight;
            } else { // HUG 또는 미지정
                if (node.children && node.children.length > 0) {
                    if (mode === "VERTICAL") {
                        let total = pTop + pBottom;
                        node.children.forEach((child, idx) => {
                            total += child.computedHeight;
                            if (idx < node.children.length - 1) total += spacing;
                        });
                        node.computedHeight = total;
                    } else if (mode === "HORIZONTAL") {
                        let max = 0;
                        node.children.forEach(child => {
                            if (child.computedHeight > max) max = child.computedHeight;
                        });
                        node.computedHeight = max + pTop + pBottom;
                    } else { // NONE
                        let max = 0;
                        node.children.forEach(child => {
                            const edge = (child.style.y || 0) + child.computedHeight;
                            if (edge > max) max = edge;
                        });
                        node.computedHeight = max + pTop + pBottom;
                    }
                } else {
                    node.computedHeight = 100;
                }
            }
        }
    }

    /**
     * 절대 위치 설정 (Pass 2)
     */
    function solvePosition(node, x = 0, y = 0) {
        if (!node) return;

        node.computedX = x;
        node.computedY = y;

        const style = node.style || {};
        const type = node.type;

        if (type === "FRAME" && node.children && node.children.length > 0) {
            const mode = style.layoutMode || "NONE";
            const spacing = style.itemSpacing || 0;
            const pTop = style.paddingTop || 0;
            const pBottom = style.paddingBottom || 0;
            const pLeft = style.paddingLeft || 0;
            const pRight = style.paddingRight || 0;

            let curX = x + pLeft;
            let curY = y + pTop;

            if (mode === "VERTICAL") {
                node.children.forEach(child => {
                    let childX = curX;
                    // 정렬 보정
                    if (style.alignItems === "CENTER") {
                        childX = x + (node.computedWidth - child.computedWidth) / 2;
                    } else if (style.alignItems === "END") {
                        childX = x + node.computedWidth - pRight - child.computedWidth;
                    }
                    solvePosition(child, childX, curY);
                    curY += child.computedHeight + spacing;
                });
            } 
            else if (mode === "HORIZONTAL") {
                node.children.forEach(child => {
                    let childY = curY;
                    if (style.alignItems === "CENTER") {
                        childY = y + (node.computedHeight - child.computedHeight) / 2;
                    } else if (style.alignItems === "END") {
                        childY = y + node.computedHeight - pBottom - child.computedHeight;
                    }
                    solvePosition(child, curX, childY);
                    curX += child.computedWidth + spacing;
                });
            } 
            else { // NONE
                node.children.forEach(child => {
                    const cx = x + (child.style.x || 0);
                    const cy = y + (child.style.y || 0);
                    solvePosition(child, cx, cy);
                });
            }
        }
    }

    /**
     * 최종 SVG 스트링 빌드 (Pass 3)
     */
    function generateSVG(rootNode) {
        const width = rootNode.computedWidth || 1200;
        const height = rootNode.computedHeight || 800;

        const innerContent = buildNodeSVG(rootNode);

        return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <style>
    .svg-text {
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
    }
  </style>
${innerContent}
</svg>`;
    }

    /**
     * 개별 노드 SVG 렌더링
     */
    function buildNodeSVG(node) {
        if (!node) return "";

        const style = node.style || {};
        const type = node.type;
        const x = node.computedX || 0;
        const y = node.computedY || 0;
        const w = node.computedWidth || 0;
        const h = node.computedHeight || 0;

        if (type === "FRAME") {
            let bgRect = "";
            // 배경색이 투명이 아닐 때만 사각형 삽입
            if (style.backgroundColor && style.backgroundColor !== "transparent") {
                const rx = style.borderRadius ? `rx="${style.borderRadius}"` : "";
                const stroke = style.borderWidth ? `stroke="${style.borderColor || '#000000'}" stroke-width="${style.borderWidth}"` : "";
                bgRect = `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${style.backgroundColor}" ${rx} ${stroke} />\n`;
            }

            let childrenContent = "";
            if (node.children) {
                childrenContent = node.children.map(child => buildNodeSVG(child)).join("\n");
            }

            // 피그마가 <g>를 프레임으로 파싱할 수 있게 메타 속성을 감쌉니다.
            return `<g id="${escapeXml(node.name || 'Frame')}">
${bgRect}${childrenContent}
</g>`;
        } 
        
        else if (type === "RECTANGLE") {
            const rx = style.borderRadius ? `rx="${style.borderRadius}"` : "";
            const stroke = style.borderWidth ? `stroke="${style.borderColor || '#000000'}" stroke-width="${style.borderWidth}"` : "";
            const fill = style.backgroundColor || "#CCCCCC";
            
            return `  <rect id="${escapeXml(node.name || 'Rectangle')}" x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${rx} ${stroke} />`;
        } 
        
        else if (type === "TEXT") {
            const fontSize = style.fontSize || 14;
            let fontWeight = "normal";
            if (style.fontWeight === "bold") fontWeight = "bold";
            else if (style.fontWeight === "medium") fontWeight = "500";
            else if (style.fontWeight === "light") fontWeight = "300";

            const fill = style.color || "#000000";
            const characters = escapeXml(node.characters || "");

            // SVG 텍스트가 위에서 아래로 올바르게 시작하도록 dominant-baseline="hanging" 사용
            // 피그마는 dominant-baseline 속성을 통해 텍스트 프레임 시작점을 정확히 맵핑합니다.
            return `  <text id="${escapeXml(node.name || 'Text')}" class="svg-text" x="${x}" y="${y}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${fill}" dominant-baseline="hanging">${characters}</text>`;
        }

        return "";
    }

    function escapeXml(unsafe) {
        return unsafe.replace(/[<>&'"]/g, (c) => {
            switch (c) {
                case '<': return '&lt;';
                case '>': return '&gt;';
                case '&': return '&amp;';
                case '\'': return '&apos;';
                case '"': return '&quot;';
                default: return c;
            }
        });
    }
});
