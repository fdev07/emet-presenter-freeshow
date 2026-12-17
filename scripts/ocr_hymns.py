import zipfile
import sys
import os
import Quartz
import Vision
from Cocoa import NSURL
import json
import re

def extract_text_from_image(image_path):
    input_url = NSURL.fileURLWithPath_(image_path)
    handler = Vision.VNImageRequestHandler.alloc().initWithURL_options_(input_url, None)
    request = Vision.VNRecognizeTextRequest.alloc().init()
    request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
    request.setUsesLanguageCorrection_(True)
    request.setRecognitionLanguages_(["es"])
    
    success, error = handler.performRequests_error_([request], None)
    if not success:
        return ""
        
    results = request.results()
    text = ""
    for observation in results:
        candidates = observation.topCandidates_(1)
        if candidates:
            text += candidates[0].string() + "\n"
            
    return text.strip()

def process_hymnal_directory(dir_path, output_json):
    hymns = []
    
    # Get all .ppsx files
    files = [f for f in os.listdir(dir_path) if f.endswith(".ppsx")]
    files.sort(key=lambda x: int(re.search(r'^(\d{3})', x).group(1)) if re.search(r'^(\d{3})', x) else 9999)
    
    for filename in files:
        filepath = os.path.join(dir_path, filename)
        match = re.match(r'^(\d{3})', filename)
        if not match:
            continue
            
        num = match.group(1)
        print(f"Processing Hymn {num}: {filename}")
        
        hymn_data = {
            "number": num,
            "title": f"Himno {num}",
            "slides": []
        }
        
        try:
            with zipfile.ZipFile(filepath, 'r') as zip_ref:
                image_files = [f for f in zip_ref.namelist() if f.startswith('ppt/media/image') and (f.endswith('.jpg') or f.endswith('.jpeg') or f.endswith('.png'))]
                # Sort images basically by file number
                image_files.sort(key=lambda x: int(''.join(filter(str.isdigit, x.split('/')[-1]))))
                
                # We skip images that might be logos if they are very small?
                # Actually, let's just OCR all and filter out empty text.
                for img in image_files:
                    out_path = zip_ref.extract(img, '/tmp')
                    
                    # Optional: check file size to skip small logos
                    if os.path.getsize(out_path) < 10000: # skip < 10KB images
                        os.remove(out_path)
                        continue
                        
                    text = extract_text_from_image(out_path)
                    
                    if text and len(text.strip()) > 3 and not text.strip().isdigit():
                        # If this is the first slide, try to extract the title
                        if not hymn_data["slides"]:
                            # The first slide often has the number and title, e.g. "1 Cantad alegres\nal Señor"
                            lines = text.split('\n')
                            title_lines = [l for l in lines if 'Salmo' not in l and not l.isdigit()]
                            if title_lines:
                                raw_title = ' '.join(title_lines).replace(num, '').strip()
                                if raw_title:
                                    hymn_data["title"] = raw_title
                            
                            hymn_data["slides"].append(text)
                        else:
                            # Clean up slide numbers at the bottom (e.g. "1", "2")
                            lines = text.split('\n')
                            clean_lines = [l for l in lines if not l.strip().isdigit() and 'ACES' not in l.upper()]
                            clean_text = '\n'.join(clean_lines).strip()
                            if clean_text:
                                hymn_data["slides"].append(clean_text)
                    
                    os.remove(out_path)
                    
        except Exception as e:
            print(f"Error processing {filename}: {e}")
            
        hymns.append(hymn_data)
        
        # Save every time to not lose progress
        with open(output_json, 'w', encoding='utf-8') as f:
            json.dump(hymns, f, ensure_ascii=False, indent=2)

if __name__ == "__main__":
    dir_path = "himnos"
    output_json = "hymns_db.json"
    process_hymnal_directory(dir_path, output_json)
    print("DONE!")

