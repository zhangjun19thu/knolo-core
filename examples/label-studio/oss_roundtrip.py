# SPDX-License-Identifier: Apache-2.0
"""Optional integration check. Run in a disposable venv with label-studio==1.23.2.

Creates a new local SQLite database and uses the Django test client. No HTTP
listener, existing Label Studio installation data or real reviewers are needed.
See oss-roundtrip.md in this directory for setup and the separate browser check.
"""
import json
import logging
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
from importlib.metadata import version

HERE = Path(__file__).resolve().parent
NODE = shutil.which("node")
SUPPORT = "Supported"
OPPOSE = "Contradicted"
UNSURE = "Insufficient evidence"
PENDING = ("pending", None)
EXPECTED = {
    "P01": ("agreed", SUPPORT),
    "P02": ("overridden", UNSURE),
    "P03": PENDING,
    "P04": ("reviewed after abstention", UNSURE),
    "P05": ("disputed", None),
    "P06": PENDING,
}


def local_only(event, args):
    if event in {"socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo"}:
        raise OSError("Network disabled for this integration test")


def configure(root):
    # Start in a fresh process, before importing Django or Label Studio.
    os.chdir(root)
    allowed = {"SYSTEMROOT", "WINDIR", "PATH", "PATHEXT", "SYSTEMDRIVE", "LANG"}
    for key in list(os.environ):
        if key.upper() not in allowed:
            del os.environ[key]
    for key in ("HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TMP", "TEMP", "TMPDIR", "XDG_CACHE_HOME"):
        os.environ[key] = str(root)
    tempfile.tempdir = str(root)
    db = root / "check.sqlite3"
    os.environ.update(
        LABEL_STUDIO_BASE_DATA_DIR=str(root),
        LABEL_STUDIO_DATABASE_NAME=str(db),
        LABEL_STUDIO_DJANGO_DB="sqlite",
        LABEL_STUDIO_SENTRY_DSN="",
        LABEL_STUDIO_FRONTEND_SENTRY_DSN="",
        LABEL_STUDIO_COLLECT_ANALYTICS="false",
        LABEL_STUDIO_FEATURE_FLAGS_OFFLINE="true",
        LABEL_STUDIO_LOG_LEVEL="ERROR",
        LABEL_STUDIO_SECRET_KEY=secrets.token_urlsafe(32),
        OPENBLAS_NUM_THREADS="1",
        OMP_NUM_THREADS="1",
    )
    sys.addaudithook(local_only)
    # Ignore the startup version check's expected offline warning.
    logging.disable(logging.WARNING)
    from label_studio.server import _setup_env

    _setup_env()
    from django.conf import settings
    from django.core.management import call_command

    database = settings.DATABASES["default"]
    assert database["ENGINE"] == "django.db.backends.sqlite3"
    assert Path(database["NAME"]).resolve() == db
    assert Path(settings.BASE_DATA_DIR).resolve() == root
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    call_command("migrate", verbosity=0, interactive=False, no_color=True)


def reviewer(number, org=None):
    from django.conf import settings
    from django.test import Client
    from organizations.models import Organization
    from users.models import User

    password = secrets.token_urlsafe(24)
    user = User.objects.create_user(email=f"review-{number}@example.invalid", password=password)
    if org is None:
        org = Organization.create_organization(created_by=user, title="Local test")
    else:
        org.add_user(user)
    user.active_organization = org
    user.save()
    client = Client(HTTP_HOST="localhost")
    login = "/user/login/"
    assert client.get(login).status_code == 200
    field = client.cookies[settings.CSRF_COOKIE_NAME].value
    credentials = {"email": user.email, "password": password, "csrfmiddlewaretoken": field}
    assert client.post(login, credentials).status_code == 302
    client.defaults["HTTP_X_CSRFTOKEN"] = client.cookies[settings.CSRF_COOKIE_NAME].value
    return client, org


def post(client, path, data):
    response = client.post(path, data, content_type="application/json")
    assert response.status_code in (200, 201), (path, response.status_code)
    return response.json()


def answer(choice):
    if choice is None:
        return {"result": [], "was_cancelled": True}
    control = {
        "type": "choices",
        "from_name": "verdict",
        "to_name": "reply",
        "value": {"choices": [choice]},
    }
    return {"result": [control], "was_cancelled": False}


def exercise(root):
    batch = root / "batch"
    command = [NODE, HERE / "demo.mjs"]
    subprocess.run([*command, "prepare", batch], check=True)
    tasks = json.loads((batch / "tasks.json").read_bytes())
    one, org = reviewer(1)
    config = (HERE / "config.xml").read_text(encoding="utf-8")
    project = post(one, "/api/projects/", {"title": "Print desk", "label_config": config})
    url = "/api/projects/" + str(project["id"])
    stats = post(one, url + "/import?return_task_ids=true", tasks)
    assert (stats["task_count"], stats["prediction_count"], stats["annotation_count"]) == (6, 3, 0)

    def check(name, want, everything=True):
        suffix = "&download_all_tasks=true" if everything else ""
        response = one.get(url + "/export?exportType=JSON" + suffix)
        assert response.status_code == 200
        raw = b"".join(response.streaming_content) if response.streaming else response.content
        dest = root / (name + ".json")
        dest.write_bytes(raw)
        rows = json.loads(raw)
        ids = {r["data"]["case_id"]: r["id"] for r in rows}
        included = set(EXPECTED) if everything else set(EXPECTED) - {"P06"}
        assert set(ids) == included and len(rows) == len(included)
        result = subprocess.check_output([*command, "audit", batch, dest])
        actual = [(r["case_id"], r["status"], r["verdict"]) for r in json.loads(result)]
        assert actual == [(key, *value) for key, value in want.items()], actual
        print(name, len(rows), "exported,", len(actual), "audited")
        return ids

    initial = dict.fromkeys(EXPECTED, PENDING)
    ids = check("initial", initial)
    draft = post(one, f"/api/tasks/{ids['P01']}/drafts", {"result": answer(SUPPORT)["result"]})
    check("draft", initial)
    two, _ = reviewer(2, org)
    three, _ = reviewer(3, org)
    for client, case, choice in (
        (one, "P01", SUPPORT),
        (one, "P02", UNSURE),
        (one, "P03", None),
        (one, "P04", UNSURE),
        (one, "P05", SUPPORT),
        (two, "P04", UNSURE),
        (two, "P05", OPPOSE),
        (three, "P05", SUPPORT),
    ):
        payload = answer(choice)
        if case == "P01":
            payload["draft_id"] = draft["id"]
        saved = post(client, f"/api/tasks/{ids[case]}/annotations/", payload)
        assert saved["was_cancelled"] == (choice is None)
        if choice:
            assert saved["result"][0]["value"]["choices"] == [choice]
    check("default", EXPECTED, everything=False)
    check("full", EXPECTED)


def main():
    if not (__debug__ and sys.flags.isolated and sys.prefix != sys.base_prefix):
        raise SystemExit("Use python -I in an isolated virtual environment, without -O.")
    if version("label-studio") != "1.23.2" or not NODE:
        raise SystemExit("Use Label Studio 1.23.2 and put Node.js on PATH.")
    original = Path.cwd()
    with tempfile.TemporaryDirectory(prefix="knolo-print-desk-") as temp:
        try:
            root = Path(temp).resolve()
            configure(root)
            from django.db import connections

            try:
                exercise(root)
            finally:
                connections.close_all()
        finally:
            os.chdir(original)


if __name__ == "__main__":
    main()
