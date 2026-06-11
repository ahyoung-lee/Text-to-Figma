import os
import shutil

REFERZIP_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "referzip")

def init_referzip():
    """referzip 폴더가 없으면 생성합니다."""
    if not os.path.exists(REFERZIP_DIR):
        os.makedirs(REFERZIP_DIR)

def clear_referzip():
    """referzip 폴더 내부의 모든 기존 자산을 삭제합니다."""
    init_referzip()
    for filename in os.listdir(REFERZIP_DIR):
        file_path = os.path.join(REFERZIP_DIR, filename)
        try:
            if os.path.isfile(file_path) or os.path.islink(file_path):
                os.unlink(file_path)
            elif os.path.isdir(file_path):
                shutil.rmtree(file_path)
        except Exception as e:
            print(f"파일 삭제 실패 ({file_path}): {e}")

def save_reference(image_data: bytes = None, image_ext: str = ".jpg", url_text: str = None):
    """
    이전 에셋을 지우고 새로운 에셋을 referzip에 저장합니다.
    image_data가 제공되면 ref_image.jpg (혹은 해당하는 확장자)로 저장합니다.
    url_text가 제공되면 ref_url.txt로 저장합니다.
    """
    clear_referzip()
    
    saved_files = []
    
    if image_data:
        # 확장자 표준화 (.jpg로 강제하거나 원본 확장자 유지)
        ext = image_ext if image_ext.startswith(".") else f".{image_ext}"
        if ext.lower() not in [".jpg", ".jpeg", ".png", ".webp"]:
            ext = ".jpg" # fallback
            
        image_path = os.path.join(REFERZIP_DIR, f"ref_image{ext}")
        with open(image_path, "wb") as f:
            f.write(image_data)
        saved_files.append(image_path)
        
    if url_text is not None and url_text.strip() != "":
        url_path = os.path.join(REFERZIP_DIR, "ref_url.txt")
        with open(url_path, "w", encoding="utf-8") as f:
            f.write(url_text.strip())
        saved_files.append(url_path)
        
    return saved_files

def get_current_reference():
    """현재 referzip에 들어있는 레퍼런스 파일 정보를 반환합니다."""
    init_referzip()
    image_file = None
    url_content = None
    
    for filename in os.listdir(REFERZIP_DIR):
        file_path = os.path.join(REFERZIP_DIR, filename)
        if filename.startswith("ref_image"):
            image_file = file_path
        elif filename == "ref_url.txt":
            try:
                with open(file_path, "r", encoding="utf-8") as f:
                    url_content = f.read().strip()
            except Exception as e:
                print(f"URL 텍스트 파일 읽기 실패: {e}")
                
    return {
        "image_path": image_file,
        "url_content": url_content
    }
