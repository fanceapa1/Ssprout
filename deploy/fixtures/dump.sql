--
-- PostgreSQL database dump
--


-- Dumped from database version 19.0
-- Dumped by pg_dump version 19.0

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: friends_count(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.friends_count() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  d int := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE -1 END;
  r record;
BEGIN
  IF TG_OP = 'INSERT' THEN r := NEW; ELSE r := OLD; END IF;
  IF TG_TABLE_NAME = 'friendships' THEN
    UPDATE accounts SET friend_count = friend_count + d WHERE id = r.a_id;
    UPDATE accounts SET friend_count = friend_count + d WHERE id = r.b_id;
  ELSIF TG_TABLE_NAME = 'friend_requests' THEN
    UPDATE accounts SET outgoing_count = outgoing_count + d WHERE id = r.from_id;
  ELSE
    UPDATE accounts SET invite_count = invite_count + d WHERE id = r.account_id;
  END IF;
  RETURN NULL;
END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounts (
    id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    claimed_at timestamp with time zone,
    username text,
    password_hash text,
    key_hash text,
    display_name text,
    friend_code text,
    visibility text DEFAULT 'friends'::text NOT NULL,
    friend_count integer DEFAULT 0 NOT NULL,
    outgoing_count integer DEFAULT 0 NOT NULL,
    invite_count integer DEFAULT 0 NOT NULL,
    CONSTRAINT accounts_display_name_length CHECK (((char_length(display_name) >= 1) AND (char_length(display_name) <= 24))),
    CONSTRAINT accounts_friend_code_shape CHECK ((friend_code ~ '^[a-z]{3,7}-[a-z]{3,7}-[a-z]{3,7}-[0-9]{2}$'::text)),
    CONSTRAINT accounts_friend_limit CHECK (((friend_count >= 0) AND (friend_count <= 50))),
    CONSTRAINT accounts_friends_named CHECK (((claimed_at IS NOT NULL) OR ((display_name IS NULL) AND (friend_code IS NULL)))),
    CONSTRAINT accounts_invite_limit CHECK (((invite_count >= 0) AND (invite_count <= 10))),
    CONSTRAINT accounts_named_whole CHECK ((((claimed_at IS NULL) AND (username IS NULL) AND (password_hash IS NULL) AND (key_hash IS NULL)) OR ((claimed_at IS NOT NULL) AND (username IS NOT NULL) AND (password_hash IS NOT NULL) AND (key_hash IS NOT NULL)))),
    CONSTRAINT accounts_outgoing_limit CHECK (((outgoing_count >= 0) AND (outgoing_count <= 20))),
    CONSTRAINT accounts_username_canonical CHECK (((username ~ '^[a-z0-9]([._-]?[a-z0-9])+$'::text) AND ((length(username) >= 3) AND (length(username) <= 32)))),
    CONSTRAINT accounts_visibility CHECK ((visibility = ANY (ARRAY['friends'::text, 'private'::text])))
);


--
-- Name: blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blocks (
    blocker_id uuid NOT NULL,
    blocked_id uuid NOT NULL,
    blocked_name text,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT blocks_check CHECK ((blocker_id <> blocked_id))
);


--
-- Name: devices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.devices (
    id uuid NOT NULL,
    account_id uuid NOT NULL,
    token_hash text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone NOT NULL,
    signed_in_at timestamp with time zone,
    CONSTRAINT devices_name_check CHECK (((length(name) >= 1) AND (length(name) <= 64))),
    CONSTRAINT devices_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: friend_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.friend_requests (
    id uuid NOT NULL,
    from_id uuid NOT NULL,
    to_id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    declined_at timestamp with time zone,
    CONSTRAINT friend_requests_check CHECK ((from_id <> to_id))
);


--
-- Name: friendships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.friendships (
    a_id uuid NOT NULL,
    b_id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT friendships_check CHECK ((a_id < b_id))
);


--
-- Name: gardens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gardens (
    account_id uuid NOT NULL,
    revision bigint NOT NULL,
    schema_version integer NOT NULL,
    doc jsonb NOT NULL,
    snapshot jsonb,
    size_bytes integer NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    visit_salt uuid DEFAULT gen_random_uuid() NOT NULL,
    CONSTRAINT gardens_revision_check CHECK ((revision >= 1)),
    CONSTRAINT gardens_schema_version_check CHECK ((schema_version >= 1)),
    CONSTRAINT gardens_size_bytes_check CHECK ((size_bytes > 0))
);


--
-- Name: invites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invites (
    id uuid NOT NULL,
    token_hash text NOT NULL,
    account_id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT invites_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: rate_windows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rate_windows (
    key text NOT NULL,
    count bigint NOT NULL,
    reset_at timestamp with time zone NOT NULL,
    CONSTRAINT rate_windows_count_check CHECK ((count > 0)),
    CONSTRAINT rate_windows_key_check CHECK ((key ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reports (
    id uuid NOT NULL,
    reporter_id uuid,
    reported_id uuid NOT NULL,
    kind text NOT NULL,
    reported_name text,
    created_at timestamp with time zone NOT NULL,
    resolved_at timestamp with time zone,
    CONSTRAINT reports_kind_check CHECK ((kind = 'name'::text))
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    id text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Data for Name: accounts; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.accounts VALUES
	('00000000-0000-4000-8000-000000000001', '2026-01-01 00:00:00+00', '2026-01-01 00:00:00+00', '2026-01-01 00:00:00+00', 'fern', 'not-a-hash', 'not-a-hash', 'O''Fern; -- \ 庭', NULL, 'friends', 0, 0, 0);


--
-- Data for Name: blocks; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: devices; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.devices VALUES
	('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', '0000000000000000000000000000000000000000000000000000000000000000', 'Phone', '2026-01-01 00:00:00+00', '2026-01-01 00:00:00+00', NULL);


--
-- Data for Name: friend_requests; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: friendships; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: gardens; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.gardens VALUES
	('00000000-0000-4000-8000-000000000001', 3, 5, '{"note": "line one\nit''s a garden; 庭 \\restrict", "version": 5}', NULL, 100, '2026-01-01 00:00:00+00', '00000000-0000-4000-8000-000000000002');


--
-- Data for Name: invites; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: reports; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: schema_migrations; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.schema_migrations VALUES
	('000-init', '2026-12-25 01:43:59.706+00'),
	('001-accounts', '2026-12-25 01:43:59.748+00'),
	('002-gardens', '2026-12-25 01:43:59.757+00'),
	('004-friends', '2026-12-25 01:43:59.963+00'),
	('005-rate-windows', '2026-12-25 01:43:59.971+00'),
	('006-visit-salt', '2026-12-25 01:43:59.993+00');


--
-- Name: accounts accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);


--
-- Name: blocks blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_pkey PRIMARY KEY (blocker_id, blocked_id);


--
-- Name: devices devices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.devices
    ADD CONSTRAINT devices_pkey PRIMARY KEY (id);


--
-- Name: devices devices_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.devices
    ADD CONSTRAINT devices_token_hash_key UNIQUE (token_hash);


--
-- Name: friend_requests friend_requests_pair; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_requests
    ADD CONSTRAINT friend_requests_pair UNIQUE (from_id, to_id);


--
-- Name: friend_requests friend_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_requests
    ADD CONSTRAINT friend_requests_pkey PRIMARY KEY (id);


--
-- Name: friendships friendships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_pkey PRIMARY KEY (a_id, b_id);


--
-- Name: gardens gardens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gardens
    ADD CONSTRAINT gardens_pkey PRIMARY KEY (account_id);


--
-- Name: invites invites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_pkey PRIMARY KEY (id);


--
-- Name: invites invites_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_token_hash_key UNIQUE (token_hash);


--
-- Name: rate_windows rate_windows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rate_windows
    ADD CONSTRAINT rate_windows_pkey PRIMARY KEY (key);


--
-- Name: reports reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (id);


--
-- Name: accounts_friend_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX accounts_friend_code ON public.accounts USING btree (friend_code) WHERE (friend_code IS NOT NULL);


--
-- Name: accounts_unclaimed_idle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX accounts_unclaimed_idle ON public.accounts USING btree (last_seen_at) WHERE (claimed_at IS NULL);


--
-- Name: accounts_username; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX accounts_username ON public.accounts USING btree (username) WHERE (username IS NOT NULL);


--
-- Name: blocks_blocked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_blocked ON public.blocks USING btree (blocked_id);


--
-- Name: devices_account; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX devices_account ON public.devices USING btree (account_id);


--
-- Name: friend_requests_to; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX friend_requests_to ON public.friend_requests USING btree (to_id);


--
-- Name: friendships_b; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX friendships_b ON public.friendships USING btree (b_id);


--
-- Name: invites_account; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX invites_account ON public.invites USING btree (account_id, expires_at);


--
-- Name: invites_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX invites_expires ON public.invites USING btree (expires_at);


--
-- Name: rate_windows_reset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rate_windows_reset ON public.rate_windows USING btree (reset_at);


--
-- Name: reports_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reports_open ON public.reports USING btree (reporter_id, reported_id) WHERE (resolved_at IS NULL);


--
-- Name: reports_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_queue ON public.reports USING btree (created_at) WHERE (resolved_at IS NULL);


--
-- Name: reports_reported; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_reported ON public.reports USING btree (reported_id);


--
-- Name: reports_reporter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_reporter ON public.reports USING btree (reporter_id);


--
-- Name: friend_requests friend_requests_count; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER friend_requests_count AFTER INSERT OR DELETE ON public.friend_requests FOR EACH ROW EXECUTE FUNCTION public.friends_count();


--
-- Name: friendships friendships_count; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER friendships_count AFTER INSERT OR DELETE ON public.friendships FOR EACH ROW EXECUTE FUNCTION public.friends_count();


--
-- Name: invites invites_count; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER invites_count AFTER INSERT OR DELETE ON public.invites FOR EACH ROW EXECUTE FUNCTION public.friends_count();


--
-- Name: blocks blocks_blocked_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: blocks blocks_blocker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: devices devices_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.devices
    ADD CONSTRAINT devices_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: friend_requests friend_requests_from_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_requests
    ADD CONSTRAINT friend_requests_from_id_fkey FOREIGN KEY (from_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: friend_requests friend_requests_to_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_requests
    ADD CONSTRAINT friend_requests_to_id_fkey FOREIGN KEY (to_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: friendships friendships_a_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_a_id_fkey FOREIGN KEY (a_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: friendships friendships_b_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_b_id_fkey FOREIGN KEY (b_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: gardens gardens_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gardens
    ADD CONSTRAINT gardens_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: invites invites_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: reports reports_reported_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reported_id_fkey FOREIGN KEY (reported_id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: reports reports_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.accounts(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--


