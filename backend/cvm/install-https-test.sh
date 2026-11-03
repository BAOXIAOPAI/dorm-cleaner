#!/bin/sh
# Dedicated CVM trial ingress. Root/leaf keys remain on this host only.
set -eu
test "$(id -u)" = 0
test -f /etc/nginx/nginx.conf
tls=/etc/susu-cvm/tls
install -d -m 700 "$tls"
umask 077
if test ! -f "$tls/ca.pem"; then
  test ! -e "$tls/ca.key"
  openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -sha256 \
    -keyout "$tls/ca.key" -out "$tls/ca.pem" -subj '/CN=Susu CVM isolated test CA' \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign'
fi
if test ! -f "$tls/server.pem"; then
  test ! -e "$tls/server.key"
  openssl req -new -newkey rsa:2048 -nodes -keyout "$tls/server.key" -out "$tls/server.csr" -subj '/CN=192.0.2.10'
  cat > "$tls/server.ext" <<'EOF'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:192.0.2.10
EOF
  openssl x509 -req -in "$tls/server.csr" -CA "$tls/ca.pem" -CAkey "$tls/ca.key" \
    -CAcreateserial -out "$tls/server.pem" -days 90 -sha256 -extfile "$tls/server.ext"
fi
openssl verify -CAfile "$tls/ca.pem" -verify_ip 192.0.2.10 "$tls/server.pem"
cat > /etc/nginx/conf.d/susu-cvm.conf <<'EOF'
limit_req_zone $binary_remote_addr zone=susu_cvm:2m rate=5r/s;
server {
  listen 443 ssl;
  server_name 192.0.2.10;
  ssl_certificate /etc/susu-cvm/tls/server.pem;
  ssl_certificate_key /etc/susu-cvm/tls/server.key;
  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_session_cache shared:susu_tls:1m;
  server_tokens off;
  access_log off;
  client_max_body_size 64k;
  client_body_timeout 15s;
  keepalive_timeout 15s;
  location = /healthz {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header X-Susu-Client-IP $remote_addr;
  }
  location /v1/ {
    limit_req zone=susu_cvm burst=20 nodelay;
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host 192.0.2.10;
    proxy_set_header X-Susu-Client-IP $remote_addr;
    proxy_set_header Connection '';
    proxy_connect_timeout 3s;
    proxy_read_timeout 15s;
  }
  location = /v1/realtime {
    limit_req zone=susu_cvm burst=20 nodelay;
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host 192.0.2.10;
    proxy_set_header X-Susu-Client-IP $remote_addr;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection upgrade;
    proxy_connect_timeout 3s;
    proxy_read_timeout 75s;
    proxy_send_timeout 15s;
    proxy_buffering off;
  }
  location / { return 404; }
}
EOF
# This dedicated trial host had no existing web site. Disable only the vendor default.
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx
systemctl reload-or-restart nginx
