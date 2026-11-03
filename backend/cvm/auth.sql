-- Native CVM authentication. Only the API Unix-socket role can invoke these.
CREATE SCHEMA cvm_auth;
REVOKE ALL ON SCHEMA cvm_auth FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA cvm_auth TO susu_api,susu_worker;
CREATE TABLE cvm_auth.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  subject text NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days'
);
CREATE INDEX sessions_expiry ON cvm_auth.sessions(expires_at);
ALTER TABLE cvm_auth.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cvm_auth.sessions FROM PUBLIC,anon,authenticated,susu_api,susu_worker,service_role;
ALTER TABLE dorm_private.member_sessions ADD CONSTRAINT cvm_subject
  FOREIGN KEY(auth_subject) REFERENCES cvm_auth.sessions(subject) ON DELETE CASCADE;
CREATE FUNCTION cvm_auth.issue_session(p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expiry timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('susu:cvm:session-limit',0));
  IF (SELECT count(*) FROM cvm_auth.sessions WHERE expires_at>now())>=1000 THEN
    RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE='54000';
  END IF;
  INSERT INTO cvm_auth.sessions(token_hash) VALUES(p_hash) RETURNING expires_at INTO expiry;
  RETURN jsonb_build_object('expiresAt',expiry);
END $$;
CREATE FUNCTION cvm_auth.authenticate(p_hash text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('subject',subject,'exp',floor(extract(epoch FROM expires_at)))
    FROM cvm_auth.sessions WHERE token_hash=p_hash AND expires_at>now();
$$;
CREATE FUNCTION cvm_auth.renew_session(p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expiry timestamptz;
BEGIN
  UPDATE cvm_auth.sessions SET expires_at=now()+interval '30 days'
    WHERE token_hash=p_hash AND expires_at>now() RETURNING expires_at INTO expiry;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session expired' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('expiresAt',expiry);
END $$;
CREATE FUNCTION cvm_auth.revoke_session(p_hash text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  DELETE FROM cvm_auth.sessions WHERE token_hash=p_hash;
$$;
CREATE FUNCTION cvm_auth.prune_sessions() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  DELETE FROM cvm_auth.sessions WHERE expires_at<=now();
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cvm_auth FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION cvm_auth.issue_session(text),cvm_auth.authenticate(text),
  cvm_auth.renew_session(text),cvm_auth.revoke_session(text) TO susu_api;
GRANT EXECUTE ON FUNCTION cvm_auth.prune_sessions() TO susu_worker;
