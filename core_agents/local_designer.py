import os
import json
import traceback
from PIL import Image
import google.generativeai as genai
from dotenv import load_dotenv

# .env 로드
load_dotenv()

# Gemini API 설정
api_key = os.getenv("GEMINI_API_KEY")
if api_key and api_key != "YOUR_GEMINI_API_KEY":
    genai.configure(api_key=api_key)

# 기본 모델 설정
DEFAULT_MODEL = "gemini-2.5-flash"  # 최신 Gemini 2.5 Flash 모델 사용

# 스키마 유효성 검증 함수
def validate_figma_json(data):
    if not isinstance(data, dict):
        return False, "루트 요소는 JSON 객체(dict)여야 합니다."
        
    def validate_node(node, path="root"):
        if not isinstance(node, dict):
            return False, f"'{path}' 경로의 노드는 JSON 객체여야 합니다."
            
        if "type" not in node:
            return False, f"'{path}' 노드에 'type' 속성이 누락되었습니다."
            
        node_type = node["type"]
        if node_type not in ["FRAME", "RECTANGLE", "TEXT"]:
            return False, f"'{path}' 노드의 type이 올바르지 않습니다: {node_type} (FRAME, RECTANGLE, TEXT 중 하나여야 함)"
            
        if "name" not in node:
            return False, f"'{path}' 노드에 'name' 속성이 누락되었습니다."
            
        if "style" not in node:
            return False, f"'{path}' 노드에 'style' 속성이 누락되었습니다."
            
        style = node["style"]
        if not isinstance(style, dict):
            return False, f"'{path}' 노드의 style 속성은 JSON 객체여야 합니다."
            
        # 타입별 세부 검증
        if node_type == "FRAME":
            if "children" not in node:
                return False, f"'{path}' (FRAME) 노드에 'children' 속성이 누락되었습니다."
            if not isinstance(node["children"], list):
                return False, f"'{path}' 노드의 'children'은 배열(list) 형태여야 합니다."
            for i, child in enumerate(node["children"]):
                ok, err = validate_node(child, f"{path}.children[{i}]")
                if not ok:
                    return False, err
                    
        elif node_type == "TEXT":
            if "characters" not in node:
                return False, f"'{path}' (TEXT) 노드에 'characters' 속성이 누락되었습니다."
            if not isinstance(node["characters"], str):
                return False, f"'{path}' 노드의 'characters'는 문자열(str)이어야 합니다."
                
        elif node_type == "RECTANGLE":
            pass # RECTANGLE은 추가 필수 키 없음
            
        return True, ""

    return validate_node(data)


SYSTEM_PROMPT = """당신은 세계적인 UI/UX 웹 디자이너이자 Figma 전문가입니다.
당신의 임무는 제공된 레퍼런스(이미지 또는 웹 텍스트 자료)와 사용자의 자연어 수정 요구사항을 통합하여 현대적이고 세련되며 피그마와 100% 호환되는 UI JSON 구조를 도출하는 것입니다.

반드시 다음 규칙을 지키십시오:
1. 색상 체계는 매우 고급스럽고 일관되게 선택하십시오. 만약 사용자가 명시적으로 요구하지 않는 한, 지나치게 원색적인 빨강/노랑/파랑보다는 세련된 모노톤(백그라운드 화이트/연그레이, 텍스트 다크그레이)에 포인트 컬러를 매칭하는 식의 디자인을 하십시오. (예: 포인트 키컬러는 세련된 레드 계열 #E63946 등)
2. 프레임의 크기 및 패딩, 간격을 적절히 지정하여 요소들이 잘리지 않고 조화롭게 배치되도록 오토레이아웃 속성을 설계하십시오.
3. layoutMode는 "VERTICAL", "HORIZONTAL", "NONE" 세 가지를 지원합니다. 자식 노드들을 정렬할 때 CSS Flexbox처럼 동작하도록 설계되어 있습니다.
   - VERTICAL: 자식을 수직으로 쌓음. padding, itemSpacing, justifyContent, alignItems 설정 지원.
   - HORIZONTAL: 자식을 수평으로 배치. padding, itemSpacing, justifyContent, alignItems 설정 지원.
   - NONE: 자식들이 개별 width, height와 절대 좌표를 가짐.
4. 모든 노드는 다음 스키마를 준수해야 하며, JSON 결과만 출력해야 합니다:

[노드 타입 및 스펙]
- FRAME: 컨테이너 박스 또는 카드 레이아웃.
  {
    "type": "FRAME",
    "name": "노드 이름 (예: Navigation Bar, Product Card)",
    "style": {
      "width": 숫자 (예: 1200, 360),
      "height": 숫자 (예: 80, 240) 또는 "HUG" 또는 "FILL",
      "backgroundColor": "16진수 색상 코드 (예: #FFFFFF)",
      "borderRadius": 숫자 (모서리 반경, 예: 8),
      "layoutMode": "VERTICAL" | "HORIZONTAL" | "NONE",
      "itemSpacing": 숫자 (자식 간 간격),
      "paddingTop": 숫자, "paddingBottom": ... (사방 패딩),
      "justifyContent": "START" | "CENTER" | "END" | "SPACE_BETWEEN",
      "alignItems": "START" | "CENTER" | "END",
      "borderWidth": 숫자 (옵션),
      "borderColor": "색상코드 (옵션)"
    },
    "children": [ ... 다른 노드들 ]
  }
- TEXT: 텍스트 노드.
  {
    "type": "TEXT",
    "name": "노드 이름 (예: TitleText)",
    "characters": "화면에 보일 실제 텍스트 내용",
    "style": {
      "fontSize": 숫자 (글자 크기, 예: 18),
      "fontWeight": "normal" | "bold" | "medium" | "light",
      "color": "글자 색상 코드 (예: #111111)",
      "width": 숫자 또는 "HUG" 또는 "FILL",
      "height": 숫자 또는 "HUG" 또는 "FILL"
    }
  }
- RECTANGLE: 이미지 프레임 대용, 구분선, 또는 배경 도형.
  {
    "type": "RECTANGLE",
    "name": "노드 이름 (예: Divider, ProductImage)",
    "style": {
      "width": 숫자 또는 "FILL",
      "height": 숫자 또는 "FILL",
      "backgroundColor": "색상 코드 (예: #CCCCCC)",
      "borderRadius": 숫자 (옵션),
      "borderWidth": 숫자 (옵션),
      "borderColor": "색상코드 (옵션)"
    }
  }

[누적 수정 규칙]
기존 디자인 구조(previous_layout_json)가 주어지면, 사용자의 신규 피드백을 반영하여 수정본을 생성하십시오.
- 사용자의 수정 프롬프트가 공백인 경우, 기존 레이아웃 구조를 최대한 보존하면서 디자인 완성도(패딩 정렬, 폰트 비율 등)만 정교하게 다듬어 반환하십시오.
- 사용자의 수정 프롬프트가 존재하는 경우(예: "배경을 검은색으로 변경", "버튼 색상을 다크그레이로"), 해당 지시를 기존 디자인에 안전하게 반영하고 다른 완성도 높은 레이아웃은 그대로 유지하십시오.
- 텍스트 변경이나 배치 조정 요구 시 자식들의 순서나 스타일 속성을 영리하게 편집하십시오.

결과는 마크다운 코드 블록 없이 순수한 유효 JSON 형태의 텍스트로만 반환하십시오.
"""

def generate_ui_design(image_path=None, url_text=None, user_prompt="", previous_layout=None):
    """
    사용자의 입력 요구사항(이미지, URL, 텍스트 지시어, 이전 레이아웃)을 조합하여
    최종 Figma UI JSON 데이터를 반환합니다.
    JSON 스키마 오류 발생 시 최대 3회 재시도합니다.
    """
    if not api_key or api_key == "YOUR_GEMINI_API_KEY":
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다. .env 파일을 확인해 주세요.")
        
    model = genai.GenerativeModel(
        model_name=DEFAULT_MODEL,
        system_instruction=SYSTEM_PROMPT
    )
    
    # 입력 콘텐츠 리스트 구성
    contents = []
    
    # 1. 이미지 레퍼런스 추가 (multimodal)
    if image_path and os.path.exists(image_path):
        try:
            img = Image.open(image_path)
            contents.append(img)
            contents.append("위의 이미지 레퍼런스 레이아웃과 디자인 스타일을 참조하십시오.")
        except Exception as e:
            print(f"이미지 불러오기 실패: {e}")
            
    # 2. URL 레퍼런스 텍스트 추가
    if url_text and url_text.strip():
        contents.append(f"웹 레퍼런스 참고 자료 및 주소 내용:\n{url_text}")
        
    # 3. 이전 레이아웃 구조 추가
    if previous_layout:
        contents.append(f"이전 디자인 레이아웃 JSON 구조 (이 구조를 점진적으로 수정하십시오):\n{json.dumps(previous_layout, indent=2, ensure_ascii=False)}")
        
    # 4. 사용자 자연어 피드백 추가
    if user_prompt and user_prompt.strip():
        contents.append(f"사용자의 자연어 추가 지시사항:\n{user_prompt}")
    else:
        contents.append("사용자의 추가 지시사항이 비어있습니다. 기존 구조를 최대한 유지하고 디자인 마감을 다듬어주세요.")
        
    # JSON Schema 출력을 위한 명시적 지시
    contents.append("주의: 반드시 다른 텍스트나 설명 없이 오직 유효한 UI JSON 객체 하나만 출력하십시오.")
    
    # 3회 재시도 루프
    max_retries = 3
    last_error = ""
    
    for attempt in range(1, max_retries + 1):
        print(f"[Local Designer Subagent] UI 생성 시도 {attempt}/{max_retries}...")
        
        try:
            # generation_config에 response_mime_type을 지정하여 확실한 JSON 확보
            generation_config = {
                "response_mime_type": "application/json",
                "temperature": 0.2
            }
            
            # 이전 시도에서 오류가 있었다면, 프롬프트 끝에 오류 피드백을 추가하여 교정 유도
            attempt_contents = contents.copy()
            if last_error:
                attempt_contents.append(f"이전 생성 시도에서 다음과 같은 JSON 파싱 또는 스키마 유효성 오류가 발생했습니다. 해당 문제를 해결하십시오:\n오류 내용: {last_error}")
            
            response = model.generate_content(
                attempt_contents,
                generation_config=generation_config
            )
            
            text_response = response.text.strip()
            
            # JSON 파싱 시도
            try:
                # 마크다운 코드 블록이 섞여있다면 제거 (response_mime_type을 사용해도 가끔 마크다운 래퍼가 생길 수 있음)
                if text_response.startswith("```"):
                    lines = text_response.split("\n")
                    if lines[0].startswith("```"):
                        lines = lines[1:]
                    if lines[-1].strip() == "```":
                        lines = lines[:-1]
                    text_response = "\n".join(lines).strip()
                
                parsed_json = json.loads(text_response)
            except json.JSONDecodeError as je:
                last_error = f"JSON 디코딩 에러: {str(je)}\n출력된 결과물 원본: {text_response[:500]}"
                continue
                
            # 스키마 검증 시도
            is_valid, validation_error = validate_figma_json(parsed_json)
            if not is_valid:
                last_error = f"스키마 유효성 검증 실패: {validation_error}"
                continue
                
            # 성공 시 JSON 반환
            print(f"[Local Designer Subagent] UI 생성 성공! (시도 횟수: {attempt})")
            return parsed_json
            
        except Exception as e:
            last_error = f"Gemini API 호출 중 예외 발생: {str(e)}\n{traceback.format_exc()}"
            print(f"시도 {attempt} 실패: {last_error}")
            
    # 3회 모두 실패 시 에러 발생
    raise Exception(f"UI 디자인 생성에 최종 실패했습니다. 마지막 오류: {last_error}")
