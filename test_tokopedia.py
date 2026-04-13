import requests, re, json
url = 'https://www.tiktok.com/@story_glowithme/video/7592622161869786389'
headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'}
r = requests.get(url, headers=headers)
html = r.text

print("Testing Tokopedia URLs...")
links = re.findall(r'https://[^"]*tokopedia\.com[^"]*', html)
print(list(set(links)))

print("\nTesting SIGI_STATE...")
matches = re.findall(r'<script id="SIGI_STATE"[^>]*>(.*?)</script>', html)
if matches:
    try:
        data = json.loads(matches[0])
        print("Keys:", data.keys())
        # Let's search inside the dictionary for anything related to product
        def search_dict(d, depth=0):
            if depth > 5: return
            if isinstance(d, dict):
                for k, v in d.items():
                    if 'product' in k.lower() or 'tokopedia' in str(v).lower():
                        print(f"[{k}]: {str(v)[:200]}")
                    search_dict(v, depth+1)
            elif isinstance(d, list):
                for i in d:
                    search_dict(i, depth+1)
        search_dict(data)
    except Exception as e:
        print("Error parsing SIGI:", e)
