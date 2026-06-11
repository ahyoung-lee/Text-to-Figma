import os
import traceback
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import file_manager
from core_agents import local_designer

app = FastAPI(title="Text-to-Figma Local Orchestrator")

# CORS 설정 (로컬 개발 환경의 확장성 고려)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# referzip 폴더 초기화
file_manager.init_referzip()

# 누적 디자인 수정을 위한 인메모리 디자인 상태 관리
# 1인 사용자 로컬 도구이므로 인메모리 전역 변수로 관리합니다.
current_design_state = {
    "layout": None
}

# API 모델 정의
class GenerateRequest(BaseModel):
    user_prompt: str = ""
    use_previous: bool = True

@app.post("/api/upload")
async def upload_reference(
    image: UploadFile = File(None),
    url_text: str = Form(None)
):
    """
    레퍼런스 파일을 업로드합니다.
    기존에 referzip 폴더에 있던 에셋은 자동으로 삭제(단일 큐 오버라이트)됩니다.
    """
    try:
        image_data = None
        image_ext = ".jpg"
        
        if image:
            image_data = await image.read()
            _, ext = os.path.splitext(image.filename)
            if ext:
                image_ext = ext
                
        saved_paths = file_manager.save_reference(
            image_data=image_data,
            image_ext=image_ext,
            url_text=url_text
        )
        
        return {
            "status": "success",
            "message": "레퍼런스가 성공적으로 저장되었습니다.",
            "files": [os.path.basename(p) for p in saved_paths]
        }
    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={"status": "error", "message": f"업로드 처리 중 오류 발생: {str(e)}"}
        )

@app.post("/api/generate")
async def generate_ui(request: GenerateRequest):
    """
    현재 referzip 폴더에 저장된 레퍼런스와 사용자 추가 입력을 결합하여
    Figma UI JSON을 생성합니다. 이전 디자인 상태가 있으면 누적 수정으로 반영합니다.
    """
    # 환경 변수 검사
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key or api_key == "YOUR_GEMINI_API_KEY":
        raise HTTPException(
            status_code=400,
            detail="GEMINI_API_KEY가 설정되지 않았습니다. 루트 디렉토리의 .env 파일에 키를 기입하고 서버를 재실행해 주세요."
        )

    try:
        # 1. referzip 에셋 정보 획득
        ref_data = file_manager.get_current_reference()
        image_path = ref_data.get("image_path")
        url_content = ref_data.get("url_content")
        
        # 2. 누적 수정을 위한 이전 레이아웃 획득
        prev_layout = None
        if request.use_previous:
            prev_layout = current_design_state["layout"]
            
        # 3. Designer Subagent 트리거 (내부 3회 재시도 자동 수행됨)
        result_json = local_designer.generate_ui_design(
            image_path=image_path,
            url_text=url_content,
            user_prompt=request.user_prompt,
            previous_layout=prev_layout
        )
        
        # 4. 생성된 디자인 상태 저장 (누적 수정용)
        current_design_state["layout"] = result_json
        
        return {
            "status": "success",
            "data": result_json
        }
        
    except Exception as e:
        traceback.print_exc()
        return JSONResponse(
            status_code=500,
            content={
                "status": "error",
                "message": f"디자인 생성에 실패했습니다: {str(e)}"
            }
        )

@app.post("/api/clear-state")
async def clear_design_state():
    """누적된 디자인 히스토리 상태를 초기화하고 referzip 폴더를 비웁니다."""
    try:
        current_design_state["layout"] = None
        file_manager.clear_referzip()
        return {"status": "success", "message": "모든 세션 데이터와 레퍼런스 에셋이 초기화되었습니다."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/current-state")
async def get_current_state():
    """현재 저장된 디자인 상태와 레퍼런스 정보를 확인합니다."""
    ref_data = file_manager.get_current_reference()
    return {
        "has_layout": current_design_state["layout"] is not None,
        "layout": current_design_state["layout"],
        "references": {
            "has_image": ref_data.get("image_path") is not None,
            "url_content": ref_data.get("url_content")
        }
    }

# static 폴더 마운트 (index.html을 서비스하기 위함)
# static 폴더 경로가 존재하는지 검사 후 마운트
static_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
if not os.path.exists(static_path):
    os.makedirs(static_path)
    os.makedirs(os.path.join(static_path, "css"))
    os.makedirs(os.path.join(static_path, "js"))

# StaticFiles 마운트
app.mount("/static", StaticFiles(directory=static_path), name="static")

@app.get("/")
async def read_index():
    """루트 경로 접속 시 대시보드 페이지를 반환합니다."""
    index_file = os.path.join(static_path, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file)
    return {"message": "Welcome to Text-to-Figma! static/index.html 파일을 작성해 주세요."}

if __name__ == "__main__":
    import uvicorn
    # 로컬 브라우저에서 바로 접속 가능하도록 실행
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
