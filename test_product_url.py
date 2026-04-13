import requests, json

# Test get_product_url endpoint langsung
body = {
    'videoId': '7592622161869786389',
    'author': 'story_glowithme',
    'title': 'Untuk pemula yang masih nyari skincare atau serum',
    'cookies': []  # tanpa cookies dulu
}

r = requests.post('http://localhost:7860/get_product_url', json=body)
print('Status:', r.status_code)
print('Response:', json.dumps(r.json(), indent=2))

print()
print('=== Checking TikTok anchor API response (no cookies) ===')
r2 = requests.get(
    'https://www.tiktok.com/api/anchor/list/',
    params={'aweme_id': '7592622161869786389', 'device_platform': 'webapp', 'aid': '1988', 'region': 'ID'},
    headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
)
print('Anchor API:', r2.status_code)
d = r2.json()
print(json.dumps(d, indent=2)[:2000])
