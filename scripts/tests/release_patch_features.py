#!/usr/bin/env python3
"""Exercise patch contracts against a real, isolated candidate Panel."""
import argparse
import gzip
import hashlib
import http.cookiejar
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.error
import urllib.request


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def protected_source_snapshot(data_dir):
    """Observe the already-accepted world without changing its Auth scope."""
    source = Path(data_dir) / "instances" / "stardew"
    result = {"files": {name: hashlib.sha256((source / name).read_bytes()).hexdigest()
                        for name in (".env", "docker-compose.yml")}, "auth": []}
    identities = docker("ps", "-aq", "--filter", "label=com.docker.compose.project=stardew",
                        "--filter", "label=com.docker.compose.service=steam-auth").splitlines()
    for identity in identities:
        row = json.loads(docker("inspect", identity))[0]
        volumes = {}
        for mount in row.get("Mounts", []):
            if mount.get("Type") != "volume":
                continue
            metadata = json.loads(docker("volume", "inspect", mount["Name"]))[0]
            require(metadata["Mountpoint"] == mount["Source"], "Auth volume source changed")
            root = Path(mount["Source"])
            require(not root.is_symlink() and root.is_dir(), "Auth cache root is not an ordinary directory")
            entries, total = {}, 0
            for path in sorted(root.rglob("*")):
                require(not path.is_symlink(), "Auth cache contains an unexpected symbolic link")
                if not path.is_file():
                    continue
                before = path.stat()
                total += before.st_size
                require(total <= 16 * 1024 * 1024 and len(entries) < 1024, "Auth cache evidence exceeds bound")
                raw = path.read_bytes()
                after = path.stat()
                require((before.st_ino, before.st_size, before.st_mtime_ns) == (after.st_ino, after.st_size, after.st_mtime_ns),
                        "Auth cache changed during the read-only snapshot")
                entries[path.relative_to(root).as_posix()] = hashlib.sha256(raw).hexdigest()
            volumes[mount["Name"]] = entries
        result["auth"].append({"id": row["Id"], "image": row["Image"], "startedAt": row["State"]["StartedAt"],
                               "running": row["State"]["Running"], "config": row["Config"], "hostConfig": row["HostConfig"],
                               "mounts": row["Mounts"], "sessionFiles": volumes})
    return result


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, timeout=60).strip()


def fixture_server_contract(manifest, image_tag):
    server = manifest["server"]
    source = "sdvd/server:" + image_tag
    require(server["tag"] == image_tag and source in server["images"],
            "recommended fixture server is absent from the runtime manifest")
    return source, server["digests"][source]


def verify_fixture_server(records, expected_digest):
    require(isinstance(records, list) and len(records) == 1, "ambiguous fixture server image")
    image = records[0]
    digests = {entry.rsplit("@", 1)[-1] for entry in image.get("RepoDigests", [])}
    require(image.get("Id") == expected_digest or expected_digest in digests,
            "fixture server does not match the fixed runtime digest")
    return image["Id"]


def collect_job_logs(api, job_id):
    logs = []
    after = 0
    for _ in range(10):
        page = api("/api/jobs/" + job_id + "/logs?after=" + str(after) + "&limit=1000")["logs"]
        require(isinstance(page, list), "job logs response changed")
        if not page:
            return logs
        require(all(isinstance(line.get("id"), int) and line["id"] > after for line in page),
                "job log cursor did not advance")
        logs.extend(page)
        after = max(line["id"] for line in page)
    raise RuntimeError("controlled install job log budget exceeded")


def install_plan_names(instance):
    return {path.name for path in (instance / ".local-container" / "install-game-volumes").glob("*.json")}


def managed_install_destinations(instance, source_volume, server_image, image_id, digest, previous_plans, admitted_images=None):
    admitted_images = {server_image} if admitted_images is None else set(admitted_images)
    require(server_image in admitted_images, "selected fixture image is outside the admitted fixed references")
    environment = dict(line.split("=", 1) for line in (instance / ".env").read_text(encoding="utf-8").splitlines()
                       if "=" in line and not line.lstrip().startswith("#"))
    volume = environment.get("GAME_DATA_VOLUME", "")
    plans = {}
    for name in install_plan_names(instance) - previous_plans:
        target = Path(name).stem
        require(re.fullmatch(re.escape(instance.name) + r"_anxi-smapi-update-[0-9a-f]{24}", target),
                "unexpected managed installation destination")
        path = instance / ".local-container" / "install-game-volumes" / name
        require(not path.is_symlink(), "managed installation intent is a symlink")
        plan = json.loads(path.read_text(encoding="utf-8"))
        require(plan.get("schema") == 1 and plan.get("project") == instance.name and
                plan.get("targetVolume") == target and plan.get("image") in admitted_images and
                plan.get("imageId") == image_id and plan.get("digest") == digest and
                isinstance(plan.get("created"), bool),
                "managed installation intent differs from this controlled API request")
        plans[target] = plan
    lineage = {source_volume}
    pending = set(plans)
    while pending:
        admitted = {target for target in pending if plans[target].get("sourceVolume") in lineage}
        require(admitted, "managed installation source is outside this controlled API request")
        lineage.update(admitted)
        pending.difference_update(admitted)
    require(volume in lineage, "unexpected managed installation destination")
    return {target for target, plan in plans.items() if plan["created"]}


def record_install_evidence(directory, name, value):
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    payload = json.dumps(value, ensure_ascii=False, indent=2).encode("utf-8") + b"\n"
    path = directory / name
    with path.open("xb") as handle:
        os.chmod(path, 0o600)
        handle.write(payload)
        handle.flush()
        os.fsync(handle.fileno())
    return {"file": name, "sha256": hashlib.sha256(payload).hexdigest(), "bytes": len(payload)}


def verify_invite_setup(request, endpoint, evidence_dir):
    """Exercise the real Panel, never log in to Steam or mutate the source world."""
    source = "/api/instances/stardew"

    def read_flags(base):
        status, _, raw = request(base + "/state")
        require(status == 200, f"invite setup state returned HTTP {status}")
        state = json.loads(raw)
        require(state["instanceId"] == base.rsplit("/", 1)[1], "invite setup read the wrong world")
        return state["steamInviteSetupVisible"], state["steamInviteEnabled"], state["steamInviteAuthState"]

    source_flags = read_flags(source)
    require(type(source_flags[1]) is bool and source_flags[0] is source_flags[1],
            "a world without a preference must retain its invite intent")
    initial = read_flags(endpoint)
    require(initial[0] is False and initial[1] is False, "new world must hide Steam invite setup")
    for step, visible in enumerate((True, False), 1):
        path = endpoint + "/steam-invite-setup"
        record_install_evidence(evidence_dir, f"invite-{step}.intent.private.json",
                                {"path": path, "method": "PUT", "visible": visible, "automaticReplay": False})
        status, _, raw = request(path, {"visible": visible}, method="PUT")
        record_install_evidence(evidence_dir, f"invite-{step}.private.json",
                                {"httpStatus": status, "rawHex": raw.hex()})
        require(status == 200, f"invite setup save returned HTTP {status}")
        require(json.loads(raw)["steamInviteSetupVisible"] is visible, "wrong invite setting acknowledged")
        actual = read_flags(endpoint)
        require(actual[0] is visible and actual[1] is False and actual[2] == initial[2],
                "saving visibility changed authorization or failed to persist")
        require(read_flags(source) == source_flags, "saving visibility affected the source world")
    print("patch E2E: Steam invite visibility defaults, enable/hide and world isolation passed", flush=True)


def install_cause_tokens(logs):
    messages = "\n".join(str(line.get("message", "")) for line in logs).lower()
    known = ("Junimo .140 installation image does not match its fixed digest", "ERROR (Invalid Password)",
             "prepare image-managed installation volume", "SteamCMD install failed")
    return [token for token in known if token.lower() in messages]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", required=True)
    parser.add_argument("--cookies", required=True)
    parser.add_argument("--data-dir", required=True)
    parser.add_argument("--error-image", required=True)
    parser.add_argument("--owner", required=True)
    parser.add_argument("--install-world-id", required=True)
    parser.add_argument("--install-world-receipt", required=True)
    parser.add_argument("--cache-namespace", required=True)
    args = parser.parse_args()
    require(os.environ.get("ANXI_RELEASE_CANDIDATE_ISOLATED_DOCKER") == "1",
            "patch fixture requires the candidate's isolated Docker daemon")
    jar = http.cookiejar.MozillaCookieJar(args.cookies)
    jar.load(ignore_discard=True, ignore_expires=True)
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    api_sequence = 0

    def request(path, body=None, headers=None, method=None, anonymous=False):
        headers = dict(headers or {})
        if body is not None:
            body = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(args.url + path, body, headers, method=method)
        try:
            response = (urllib.request.urlopen if anonymous else client.open)(req, timeout=40)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            return response.status, response.headers, response.read()

    def api(path, body=None, expected=200):
        nonlocal api_sequence
        if body is not None and path.endswith("/install"):
            record_install_evidence(Path(args.data_dir) / "patch-api-evidence", str(api_sequence + 1).zfill(4) + ".intent.private.json",
                                    {"method": "POST", "path": path, "bodySHA256": hashlib.sha256(json.dumps(body).encode()).hexdigest(), "automaticReplay": False})
        status, _, raw = request(path, body)
        api_sequence += 1
        try:
            decoded = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            decoded = None
        record_install_evidence(Path(args.data_dir) / "patch-api-evidence", str(api_sequence).zfill(4) + ".private.json",
                                {"path": path, "httpStatus": status, "rawSHA256": hashlib.sha256(raw).hexdigest(), "rawHex": raw.hex(),
                                 "jobId": decoded.get("jobId") if isinstance(decoded, dict) else None})
        detail = raw.decode(errors="replace").replace("patch-fixture-secret", "[redacted]")
        require(status == expected, f"{path}: HTTP {status}, expected {expected}: {detail[:1000]}")
        return json.loads(raw)

    # Content negotiation, validation and byte ranges use the embedded build.
    status, _, html = request("/")
    require(status == 200, "candidate index missing")
    assets = re.findall(rb'/assets/index-[A-Za-z0-9_-]+\.js', html)
    require(len(set(assets)) == 1, "ambiguous frontend entry")
    asset = assets[0].decode()
    status, identity_headers, identity = request(asset)
    require(status == 200 and identity_headers.get("ETag"), "identity representation missing")
    status, compressed_headers, compressed = request(asset, headers={"Accept-Encoding": "gzip"})
    require(status == 200 and compressed_headers.get("Content-Encoding") == "gzip",
            "precompressed frontend representation missing")
    require(gzip.decompress(compressed) == identity, "gzip bytes differ from identity")
    require(compressed_headers["ETag"] != identity_headers["ETag"], "encoding ETags collide")
    for encoding, etag in (("identity", identity_headers["ETag"]), ("gzip", compressed_headers["ETag"])):
        status, _, raw = request(asset, headers={"Accept-Encoding": encoding, "If-None-Match": etag})
        require(status == 304 and not raw, "conditional request failed")
    status, _, raw = request(asset, method="HEAD")
    require(status == 200 and not raw, "HEAD returned a body")
    status, _, raw = request(asset, headers={"Range": "bytes=0-31"})
    require(status == 206 and raw == identity[:32], "range bytes changed")
    require("immutable" in identity_headers.get("Cache-Control", ""), "hashed asset not immutable")
    print("patch E2E: gzip, encoding ETags, 304, HEAD, Range and immutable assets passed", flush=True)

    require(request("/api/resources", anonymous=True)[0] == 401, "anonymous resources accepted")
    resource = api("/api/resources")
    require(resource["machine"]["scope"] == "machine", "machine scope missing")
    require(resource["machine"]["cpuCount"] > 0, "machine CPU denominator missing")
    game = next(item for item in resource["games"] if item["driverId"] == "stardew_junimo")
    require(game["sample"]["scope"] == "game" and game["worldCount"] >= 1, "game aggregation missing")
    metrics = api("/api/instances/stardew/metrics")
    require(metrics["sample"]["scope"] == "world" and metrics["machine"]["scope"] == "machine",
            "world metrics mixed with machine scope")
    deadline = time.monotonic() + 35
    while not game["sample"].get("storageTimestamp") and time.monotonic() < deadline:
        time.sleep(1)
        game = next(item for item in api("/api/resources")["games"] if item["driverId"] == "stardew_junimo")
    require(game["sample"].get("storageTimestamp"), "background storage sample did not complete")
    for _ in range(3):
        players = api("/api/instances/stardew/players")
        require(isinstance(players.get("players"), list), "player read contract changed")
    print("patch E2E: authenticated machine/game/world scopes, async storage and player reads passed", flush=True)

    # Run an actual Docker SteamCMD process with deterministic output. No Steam
    # credentials or network are used; install behavior is exercised through HTTP.
    require(re.fullmatch(r"stardew-[1-9][0-9]*", args.install_world_id), "install fixture requires its own API-created world")
    created_world = json.loads(Path(args.install_world_receipt).read_text(encoding="utf-8"))
    require(created_world.get("instance", {}).get("id") == args.install_world_id
            and created_world["instance"].get("isDefault") is False, "install world differs from the accepted create receipt")
    install_endpoint = "/api/instances/" + args.install_world_id
    instance = Path(args.data_dir) / "instances" / args.install_world_id
    env_path = instance / ".env"
    original = env_path.read_bytes()
    initial_env = dict(line.split("=", 1) for line in original.decode("utf-8").splitlines() if "=" in line and not line.startswith("#"))
    require(initial_env.get("STEAM_INVITE_ENABLED", "").strip().strip("\"'") == "false", "new install world inherited runtime Auth authorization")
    verify_invite_setup(request, install_endpoint, Path(args.data_dir) / "patch-api-evidence")
    require(env_path.read_bytes() == original, "invite visibility modified the world's game configuration")
    require(not docker("ps", "-aq", "--filter", "label=com.docker.compose.project=" + args.install_world_id,
                       "--filter", "label=com.docker.compose.service=steam-auth"), "new install world already has an Auth container")
    before_volumes = set(docker("volume", "ls", "--format", "{{.Name}}").splitlines())
    target_volume = args.owner + "-patch-install"
    require(target_volume not in before_volumes, "patch volume collision")
    options = api(install_endpoint + "/install-options")["imageTagOptions"]
    recommended = [option["tag"] for option in options if option.get("recommended")]
    require(len(recommended) == 1, "ambiguous recommended install version")
    image_tag = recommended[0]
    server_image = args.owner + "/patch-server:" + image_tag
    manifest_path = Path(__file__).resolve().parents[2] / "backend/internal/games/stardew_junimo/config/runtime_stack_manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    _, server_digest = fixture_server_contract(manifest, image_tag)
    admitted_images = {server_image} | {image for image in manifest["server"]["images"]
                                       if manifest["server"]["digests"].get(image) == server_digest}
    server_image_id = verify_fixture_server(json.loads(docker("image", "inspect", server_image)), server_digest)
    previous_plans = install_plan_names(instance)
    namespace = args.cache_namespace
    require(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}", namespace), "explicit Panel cache namespace required")
    # A fresh .140 source must not exist: an existing source is cloned and fully
    # verified before SteamCMD. The production installer creates its owned target.
    planned_volumes = {namespace + "_steamcmd-login", namespace + "_steamcmd-home",
                       instance.name + "_steamcmd-login", instance.name + "_steamcmd-root-local",
                       instance.name + "_steamcmd-user-local"}
    created_approved = set()
    evidence_dir = Path(args.data_dir) / "patch-install-evidence"
    fixture_env_written = False
    protected_before = protected_source_snapshot(args.data_dir)
    updates = {
        "SERVER_IMAGE": server_image, "SERVER_IMAGE_CANDIDATES": server_image,
        "IMAGE_VERSION": image_tag,
        "STEAMCMD_IMAGE": args.error_image, "STEAMCMD_IMAGE_CANDIDATES": args.error_image,
        "GAME_DATA_VOLUME": target_volume, "STEAM_INVITE_ENABLED": "false",
    }
    try:
        record_install_evidence(evidence_dir, "planned-volumes.private.json", {"plannedVolumes": sorted(planned_volumes),
                                "preservedExisting": sorted(planned_volumes & before_volumes), "selectedSourceVolume": target_volume,
                                "sourceVolumeExisted": False, "admittedServerImages": sorted(admitted_images), "serverImageId": server_image_id, "serverDigest": server_digest})
        record_install_evidence(evidence_dir, "protected-source-before.private.json", protected_before)
        record_install_evidence(evidence_dir, "new-world-configuration.private.json", {"instanceId": args.install_world_id,
                                "composeSHA256": hashlib.sha256((instance / "docker-compose.yml").read_bytes()).hexdigest(),
                                "initialRuntimeAuthEnabled": False, "runtimeAuthContainerCount": 0, "cacheNamespace": namespace})
        for index, volume in enumerate(sorted(planned_volumes - before_volumes)):
            created = docker("volume", "create", "--label", "com.anxi-panel.test-owner=" + args.owner, volume)
            record_install_evidence(evidence_dir, "volume-create-" + str(index) + ".private.json",
                                    {"requestedVolume": volume, "returnedVolume": created})
            require(created == volume, "fixture volume create response changed")
            created_approved.add(volume)
            metadata = json.loads(docker("volume", "inspect", volume))
            require(len(metadata) == 1 and metadata[0].get("Labels") == {"com.anxi-panel.test-owner": args.owner},
                    "fixture cache volume ownership changed")
        record_install_evidence(evidence_dir, "approved-volumes.private.json", {"plannedVolumes": sorted(planned_volumes),
                                "createdVolumes": sorted(created_approved), "preservedExisting": sorted(planned_volumes & before_volumes)})
        lines = [line for line in original.decode("utf-8").splitlines() if line.split("=", 1)[0] not in updates]
        env_path.write_text("\n".join(lines + [key + "=" + value for key, value in updates.items()]) + "\n", encoding="utf-8", newline="\n")
        fixture_env_written = True
        jobs = []
        for _ in range(2):
            require(api(install_endpoint)["id"] == args.install_world_id, "install target identity changed before retry")
            job = api(install_endpoint + "/install", {
                "steamUsername": "patch-fixture-user", "steamPassword": "patch-fixture-secret",
                "vncPassword": "Patch7!", "imageTag": image_tag,
            }, expected=202)
            job_id = job["jobId"]
            attempt = len(jobs) + 1
            record_install_evidence(evidence_dir, "attempt-" + str(attempt) + "-accepted.private.json",
                                    {"httpStatus": 202, "jobId": job_id})
            require(job_id not in jobs, "retry reused terminal job")
            jobs.append(job_id)
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                result = api("/api/jobs/" + job_id)["job"]
                if result.get("status") in ("failed", "succeeded", "canceled"):
                    break
                time.sleep(0.5)
            logs = collect_job_logs(api, job_id)
            require("patch-fixture-secret" not in json.dumps({"job": result, "logs": logs}), "job exposed fixture credential")
            receipt = record_install_evidence(evidence_dir, "attempt-" + str(attempt) + "-terminal.private.json",
                                             {"jobId": job_id, "job": result, "logs": logs})
            if result.get("status") != "failed" or "账号或密码错误" not in result.get("errorMessage", ""):
                print(json.dumps({"event": "patch-install-job-diagnostics", "jobIdSHA256": hashlib.sha256(job_id.encode()).hexdigest(),
                                  "status": result.get("status"), "logCount": len(logs), "receipt": receipt,
                                  "causeTokens": install_cause_tokens(logs)},
                                 ensure_ascii=False), flush=True)
            require(result.get("status") == "failed", "controlled install did not fail terminally")
            require("账号或密码错误" in result.get("errorMessage", ""),
                    "actionable install cause lost: " + result.get("errorMessage", ""))
            require("patch-fixture-secret" not in json.dumps(result), "job exposed fixture credential")
            state = api(install_endpoint)
            require(state.get("stateMessage") == result["errorMessage"], "instance lost durable failure cause")
        protected_after = protected_source_snapshot(args.data_dir)
        record_install_evidence(evidence_dir, "protected-source-after.private.json", protected_after)
        require(protected_before == protected_after, "installation fixture changed the accepted source Auth/session/configuration")
        print("patch E2E: real Docker install failure, durable cause and retry passed", flush=True)
    finally:
        try:
            managed_volumes = managed_install_destinations(instance, target_volume, server_image, server_image_id, server_digest, previous_plans, admitted_images) if fixture_env_written else set()
        finally:
            env_path.write_bytes(original)
        approved = created_approved | managed_volumes
        observed = set(docker("volume", "ls", "--format", "{{.Name}}").splitlines())
        require(observed - before_volumes == approved, "unexpected fixture volume identity")
        record_install_evidence(evidence_dir, "cleanup-approved.private.json", {"createdByExplicitFixtureActions": sorted(created_approved),
                                "boundManagedDestinations": sorted(managed_volumes)})
        for volume in sorted(approved):
            if volume in managed_volumes:
                metadata = json.loads(docker("volume", "inspect", volume))
                require(len(metadata) == 1 and metadata[0].get("Labels") == {
                    "com.anxi-panel.smapi-update-staging": "true", "com.anxi-panel.compose-project": instance.name,
                }, "managed fixture volume ownership changed")
            else:
                metadata = json.loads(docker("volume", "inspect", volume))
                require(len(metadata) == 1 and metadata[0].get("Labels") == {"com.anxi-panel.test-owner": args.owner},
                        "fixture volume ownership changed before cleanup")
            require(not docker("ps", "-aq", "--filter", "volume=" + volume), "fixture volume still held")
            docker("volume", "rm", volume)


if __name__ == "__main__":
    main()
