import base64
import html
import io
import json
import re
import zipfile

import requests

from odoo import api, fields, models
from odoo.exceptions import UserError

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
ANTHROPIC_VERSION = "2023-06-01"
DEFAULT_MODEL = "claude-haiku-5-5"

KNOWN_SKILLS = [
    "Python", "Java", "JavaScript", "TypeScript", "C#", "C++", "Go", "Ruby", "PHP", "SQL", "PostgreSQL",
    "MySQL", "MongoDB", "React", "Angular", "Vue", "Node.js", "Django", "Flask", "Odoo", "Docker",
    "Kubernetes", "AWS", "Azure", "GCP", "Linux", "Git", "Excel", "Power BI", "Tableau", "Accounting",
    "Tally", "Payroll", "Recruitment", "Sales", "Marketing", "SEO", "Figma", "Photoshop", "Project Management",
    "Machine Learning", "Data Analysis", "Customer Support", "Communication",
]

NAME_SKIP_WORDS = ("resume", "curriculum", "vitae", "profile", "contact", "summary", "objective")


def _clean_name_from_file(filename):
    stem = re.sub(r"\.[^.]+$", "", filename or "")
    return re.sub(r"[_\-]+", " ", stem).strip() or "Untitled candidate"


class HiringApplicantAI(models.Model):
    _inherit = "kredily.hiring.applicant"

    kredily_experience_years = fields.Float(string="Experience (years)", digits=(4, 1))
    kredily_skills = fields.Char(string="Skill keywords")

    # ---- AI connection ----------------------------------------------------

    @api.model
    def _kredily_ai_call(self, system, prompt, max_tokens=1000):
        """Sends one request to Claude. The API key is read from System Parameters."""
        params = self.env["ir.config_parameter"].sudo()
        key = (params.get_param("kredily_hiring.anthropic_api_key") or "").strip()
        if not key:
            raise UserError(
                "Kai is not connected yet. Ask an administrator to add the Anthropic API key "
                "under Settings > Technical > System Parameters as 'kredily_hiring.anthropic_api_key'.")
        model = params.get_param("kredily_hiring.ai_model") or DEFAULT_MODEL
        try:
            resp = requests.post(
                ANTHROPIC_URL,
                headers={"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION,
                         "content-type": "application/json"},
                json={"model": model, "max_tokens": max_tokens, "system": system,
                      "messages": [{"role": "user", "content": prompt}]},
                timeout=60,
            )
        except requests.RequestException as err:
            raise UserError("Kai could not reach the AI service: %s" % err)
        if resp.status_code != 200:
            raise UserError("Kai's AI service returned an error (HTTP %s). Check the API key." % resp.status_code)
        data = resp.json()
        return "".join(block.get("text", "") for block in data.get("content", [])
                       if block.get("type") == "text").strip()

    @staticmethod
    def _kredily_parse_json(text):
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end < start:
            raise UserError("Kai returned an answer that could not be read. Try again.")
        try:
            return json.loads(text[start:end + 1])
        except ValueError:
            raise UserError("Kai returned an answer that could not be read. Try again.")

    def _kredily_pipeline_rows(self, limit=300):
        now = fields.Datetime.now()
        rows = []
        for a in self.search([], order="create_date desc, id desc", limit=limit):
            age = (now - a.date_last_stage_update).days if a.date_last_stage_update else 0
            rows.append({
                "id": a.id,
                "name": a.partner_name or a.display_name,
                "job": a.job_id.name or "",
                "stage": a.stage_id.name or "",
                "source": a.source_id.name or "",
                "kai_fit_score": round(a.kredily_avg_score, 2),
                "experience_years": a.kredily_experience_years,
                "skills": a.kredily_skills or "",
                "days_in_stage": age,
            })
        return rows

    # ---- Kai Search and Ask Kai --------------------------------------------

    @api.model
    def kredily_kai_search(self, query):
        """Returns the candidate ids that match a natural-language query, best first."""
        rows = self._kredily_pipeline_rows()
        system = (
            "You filter a recruiter's candidate pipeline. Reply with JSON only, no other text, in the form "
            '{"ids": [...], "summary": "..."}. "ids" lists the id values of matching candidates, best match first. '
            "Use only ids from the list. Use an empty list when nothing matches. "
            '"summary" is one short sentence describing what was found.'
        )
        prompt = "Query: %s\n\nCandidates (JSON):\n%s" % (query, json.dumps(rows))
        data = self._kredily_parse_json(self._kredily_ai_call(system, prompt, 1500))
        valid = {r["id"] for r in rows}
        ids = [i for i in data.get("ids", []) if i in valid]
        return {"ids": ids, "summary": str(data.get("summary") or "")}

    @api.model
    def kredily_kai_ask(self, question):
        """Answers a question about the pipeline using only the pipeline data."""
        rows = self._kredily_pipeline_rows(limit=150)
        system = (
            "You are Kai, the assistant inside a hiring tool. Answer the recruiter's question using only the "
            "candidate data provided. Be brief: under 120 words. If the data does not answer the question, say so."
        )
        prompt = "Question: %s\n\nCandidate data (JSON):\n%s" % (question, json.dumps(rows))
        return self._kredily_ai_call(system, prompt, 500)

    # ---- CV upload ---------------------------------------------------------

    @api.model
    def _kredily_cv_text(self, filename, data):
        lower = (filename or "").lower()
        try:
            if lower.endswith(".pdf") or data[:4] == b"%PDF":
                from PyPDF2 import PdfReader
                reader = PdfReader(io.BytesIO(data))
                return "\n".join((page.extract_text() or "") for page in reader.pages)
            if lower.endswith(".docx"):
                with zipfile.ZipFile(io.BytesIO(data)) as archive:
                    xml = archive.read("word/document.xml").decode("utf8", "ignore")
                xml = re.sub(r"</w:p>", "\n", xml)
                return html.unescape(re.sub(r"<[^>]+>", "", xml))
        except Exception as err:
            raise UserError("Kai could not read %s: %s" % (filename, err))
        raise UserError("Kai can read PDF and Word (.docx) CVs. %s is not supported." % filename)

    @api.model
    def _kredily_cv_fields_rules(self, text, filename):
        """Reads contact details, experience and skills from CV text using patterns."""
        info = {}
        email = re.search(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", text)
        info["email"] = email.group(0) if email else ""

        info["phone"] = ""
        for m in re.finditer(r"(?<!\w)\+?\d[\d\s().-]{8,18}\d(?!\w)", text):
            if len(re.sub(r"\D", "", m.group(0))) >= 10:
                info["phone"] = m.group(0).strip()
                break

        years = []
        for m in re.finditer(r"(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b", text, re.I):
            value = float(m.group(1))
            if value >= 50:
                continue
            context = text[max(0, m.start() - 60):m.end() + 60].lower()
            years.append((("experience" in context), value))
        experienced = [v for tagged, v in years if tagged]
        pool = experienced or [v for _, v in years]
        info["experience"] = max(pool) if pool else 0.0

        name = ""
        for line in [l.strip() for l in text.splitlines() if l.strip()][:8]:
            words = line.split()
            if (2 <= len(words) <= 4 and all(w[0].isupper() and w.replace(".", "").replace("'", "").isalpha()
                                              for w in words)
                    and not any(s in line.lower() for s in NAME_SKIP_WORDS)):
                name = line
                break
        info["name"] = name or _clean_name_from_file(filename)

        lowered = text.lower()
        info["skills"] = [s for s in KNOWN_SKILLS
                          if re.search(r"(?<![\w+#.])%s(?![\w+#])" % re.escape(s.lower()), lowered)]
        info["title"] = ""
        info["company"] = ""
        return info

    @api.model
    def _kredily_cv_fields_ai(self, text):
        system = (
            "Extract details from a CV. Reply with JSON only with keys: name, email, phone, "
            "experience_years (number, total professional years), skills (list of strings), "
            "current_title, current_company. Use empty strings or 0 when unknown."
        )
        data = self._kredily_parse_json(self._kredily_ai_call(system, text[:12000], 800))
        skills = data.get("skills") or []
        return {
            "name": str(data.get("name") or ""),
            "email": str(data.get("email") or ""),
            "phone": str(data.get("phone") or ""),
            "experience": float(data.get("experience_years") or 0),
            "skills": [str(s) for s in skills if s],
            "title": str(data.get("current_title") or ""),
            "company": str(data.get("current_company") or ""),
        }

    @api.model
    def kredily_create_from_cv(self, attachment_id, job_id=False, stage_id=False):
        """Reads an uploaded CV, creates a candidate from it and links the file to that candidate."""
        attachment = self.env["ir.attachment"].sudo().browse(attachment_id)
        if not attachment.exists():
            raise UserError("The CV file could not be found. Please upload it again.")
        filename = attachment.name or "CV"
        text = self._kredily_cv_text(filename, base64.b64decode(attachment.datas or b""))
        if not text.strip():
            raise UserError("No text could be read from %s. Scanned CVs need to be typed in manually." % filename)

        params = self.env["ir.config_parameter"].sudo()
        if (params.get_param("kredily_hiring.anthropic_api_key") or "").strip():
            try:
                info = self._kredily_cv_fields_ai(text)
            except UserError:
                info = self._kredily_cv_fields_rules(text, filename)
        else:
            info = self._kredily_cv_fields_rules(text, filename)

        name = info["name"] or _clean_name_from_file(filename)
        notes = [
            info.get("company") and "Current company: %s" % info["company"],
            info.get("title") and "Current title: %s" % info["title"],
        ]
        notes = [n for n in notes if n]
        vals = {
            "name": name,
            "partner_name": name,
            "email_from": info.get("email") or False,
            "partner_phone": info.get("phone") or False,
            "kredily_experience_years": info.get("experience") or 0.0,
            "kredily_skills": ", ".join(info.get("skills") or []) or False,
        }
        if notes:
            vals["description"] = "<p>%s</p>" % "<br/>".join(html.escape(n) for n in notes)
        if job_id:
            vals["job_id"] = job_id
        if stage_id:
            vals["stage_id"] = stage_id
        applicant = self.create(vals)
        attachment.write({"res_model": "kredily.hiring.applicant", "res_id": applicant.id})
        return applicant.id
