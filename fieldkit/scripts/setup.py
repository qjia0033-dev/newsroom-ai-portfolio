from pathlib import Path
import os,secrets,sys
target=Path('.env')
if target.exists():sys.exit('已存在 .env，不会覆盖。')
text=Path('.env.example').read_text()
for k in ['DB','LEAD','EDITOR','REVIEWER']:
    text=text.replace(k+'_PASSWORD=\n',k+'_PASSWORD='+secrets.token_urlsafe(21)+'\n')
if '--ollama' in sys.argv:
    text=text.replace('OUTPUT_FORMAT=json_object','OUTPUT_FORMAT=json_schema').replace('MODE=fixture','MODE=live').replace('https://api.deepseek.com/v1','http://host.docker.internal:11434/v1').replace('deepseek-chat','qwen2.5:1.5b')
with os.fdopen(os.open(target,os.O_CREAT|os.O_WRONLY|os.O_EXCL,0o600),'w') as f:f.write(text)
print('本机配置已生成。请在 .env 中查看各账号密码。')
