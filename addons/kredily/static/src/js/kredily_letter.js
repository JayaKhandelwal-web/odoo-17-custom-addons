/** @odoo-module **/

import { Component, useState, useRef, onWillStart, onMounted, onWillUnmount } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";
import { registry } from "@web/core/registry";
import { KredilyTopbarIcons } from "./kredily_topbar_icons";

// The Kredily wordmark uses Open Sans, which Odoo only bundles for its
// print/report assets, not the backend UI this app runs in - load it
// ourselves so the inline SVG logo can actually render in it.
function _ensureKredilyFont() {
    if (!document.getElementById('kd-font-open-sans')) {
        const link = document.createElement('link');
        link.id = 'kd-font-open-sans';
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;600;700;800&display=swap';
        document.head.appendChild(link);
    }
}

const TAB_LABELS = {
    generate: 'Generate Letter',
    requests: 'Letter Requests',
    settings: 'Settings',
};

const MERGE_FIELDS = [
    { token: '{{employee_name}}', label: 'Employee Name' },
    { token: '{{first_name}}', label: 'First Name' },
    { token: '{{full_name}}', label: 'Full Name' },
    { token: '{{salutation}}', label: 'Salutation (Mr/Ms)' },
    { token: '{{employee_code}}', label: 'Employee Code' },
    { token: '{{designation}}', label: 'Designation' },
    { token: '{{department}}', label: 'Department' },
    { token: '{{date_of_joining}}', label: 'Date of Joining' },
    { token: '{{confirmation_date}}', label: 'Confirmation Date' },
    { token: '{{company_name}}', label: 'Company Name' },
    { token: '{{manager_name}}', label: 'Manager Name' },
    { token: '{{address_line_1}}', label: 'Address Line 1' },
    { token: '{{address_line_2}}', label: 'Address Line 2' },
    { token: '{{city}}', label: 'City' },
    { token: '{{state}}', label: 'State' },
    { token: '{{pincode}}', label: 'Pincode' },
    { token: '{{today}}', label: "Today's Date" },
    { token: '{{date}}', label: 'Letter Date' },
    { token: '{{authorized_signatory_name}}', label: 'Authorized Signatory Name' },
    { token: '{{authorized_signatory_designation}}', label: 'Authorized Signatory Designation' },
];

const FORMAT_BLOCK_OPTIONS = [
    { value: 'P', label: 'Paragraph' },
    { value: 'H1', label: 'Heading 1' },
    { value: 'H2', label: 'Heading 2' },
    { value: 'H3', label: 'Heading 3' },
    { value: 'BLOCKQUOTE', label: 'Quote' },
];

const FONT_NAME_OPTIONS = [
    { value: '', label: 'Default' },
    { value: 'Georgia, serif', label: 'Serif' },
    { value: 'Arial, sans-serif', label: 'Sans-serif' },
    { value: 'Courier New, monospace', label: 'Monospace' },
];

const FONT_SIZE_OPTIONS = [
    { value: '', label: 'Default' },
    { value: '10', label: '10px' },
    { value: '11', label: '11px' },
    { value: '12', label: '12px' },
    { value: '14', label: '14px' },
    { value: '16', label: '16px' },
    { value: '18', label: '18px' },
    { value: '20', label: '20px' },
    { value: '22', label: '22px' },
    { value: '24', label: '24px' },
    { value: '26', label: '26px' },
    { value: '28', label: '28px' },
    { value: '36', label: '36px' },
    { value: '48', label: '48px' },
];

const LINE_HEIGHT_OPTIONS = [
    { value: '', label: 'Default' },
    { value: '1', label: '1' },
    { value: '1.15', label: '1.15' },
    { value: '1.5', label: '1.5' },
    { value: '2', label: '2' },
    { value: '2.5', label: '2.5' },
    { value: '3', label: '3' },
];

export class KredilyLetter extends Component {
    setup() {
        _ensureKredilyFont();
        this.rpc = useService("rpc");
        this.action = useService("action");
        this.editorRef = useRef('editorBody');
        this.mergeFields = MERGE_FIELDS;
        this.formatBlockOptions = FORMAT_BLOCK_OPTIONS;
        this.fontNameOptions = FONT_NAME_OPTIONS;
        this.fontSizeOptions = FONT_SIZE_OPTIONS;
        this.lineHeightOptions = LINE_HEIGHT_OPTIONS;
        this._savedRange = null;

        this.state = useState({
            showMenuDrawer: false,
            menuDrawerOpenGroups: {},
            tab: 'generate',
            letterTypes: [],

            generateForm: { letter_type: '', template_id: '' },
            templatesForType: [],
            selectedEmployees: [],
            employeeSearch: '',
            employeeOptions: [],
            employeeSearchLoading: false,
            employeeDropdownOpen: false,
            generating: false,
            generateSuccessMsg: '',

            generateStep: 'form',
            editorTemplateId: null,
            editorTemplateName: '',
            editorHtml: '',
            mergeFieldMenuOpen: false,
            saveTemplateMenuOpen: false,
            previewOpen: false,
            previewLoading: false,
            previewPdfUrl: '',

            requests: [],
            requestsLoading: false,
            deleteRequestConfirmId: null,

            settingsTemplates: [],
            settingsLoading: false,
            templateModalOpen: false,
            templateModalMode: 'add',
            templateForm: { id: null, name: '', letter_type: '', body: '' },
            templateSaving: false,
            deleteTemplateConfirmId: null,
        });

        onWillStart(async () => {
            const res = await this.rpc('/kredily/letter/types', {});
            this.state.letterTypes = res || [];
            const ctx = (this.props.action && this.props.action.context) || {};
            if (ctx.open_tab === 'requests' || ctx.open_tab === 'settings') {
                await this.setTab(ctx.open_tab);
            }
            if (ctx.prefill_letter_type) {
                this.state.generateForm.letter_type = ctx.prefill_letter_type;
                try {
                    const tpls = await this.rpc('/kredily/letter/templates/list', { letter_type: ctx.prefill_letter_type });
                    this.state.templatesForType = tpls || [];
                } catch (e) {
                    console.error('Error loading templates for prefill:', e);
                }
                if (ctx.prefill_template_id) {
                    this.state.generateForm.template_id = ctx.prefill_template_id;
                }
            }
        });

        onMounted(() => {
            document.body.classList.add('kredily-force-fullscreen');
        });

        onWillUnmount(() => {
            document.body.classList.remove('kredily-force-fullscreen');
            this._revokePreviewUrl();
        });
    }

    get employeeName() {
        return (session.name || 'EMPLOYEE').toUpperCase();
    }

    get firstName() {
        const name = (session.name || 'there').trim();
        return name.split(/\s+/)[0];
    }

    get userInitials() {
        const name = (session.name || '').trim();
        if (!name) return '?';
        const parts = name.split(/\s+/).filter(Boolean);
        const initials = parts.length > 1
            ? parts[0][0] + parts[parts.length - 1][0]
            : parts[0].slice(0, 2);
        return initials.toUpperCase();
    }

    get breadcrumbLabel() {
        return TAB_LABELS[this.state.tab] || '';
    }

    get showManualEditor() {
        return this.state.tab === 'generate' && this.state.generateStep === 'manual';
    }

    get nowLabel() {
        const d = new Date();
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        let hours = d.getHours();
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12 || 12;
        const minutes = String(d.getMinutes()).padStart(2, '0');
        return `${d.getDate()} ${months[d.getMonth()]}, ${d.getFullYear()} ${hours}:${minutes} ${ampm}`;
    }

    toggleMenuDrawer() {
        this.state.showMenuDrawer = !this.state.showMenuDrawer;
    }

    closeMenuDrawer() {
        this.state.showMenuDrawer = false;
    }

    toggleMenuGroup(key) {
        this.state.menuDrawerOpenGroups[key] = !this.state.menuDrawerOpenGroups[key];
    }

    openCompanyProfileTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'company', open_company_tab: tab },
        });
    }

    openAttendanceSubTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'attendance', open_att_subtab: tab },
        });
    }

    openLeaveSubTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'leave', open_leave_subtab: tab },
        });
    }

    openPayrollTab(tab) {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'payroll', open_payroll_tab: tab },
        });
    }

    openMyProfileTab(tab) {
        this.action.doAction('kredily.action_kredily_directory', {
            additionalContext: { open_profile: true, open_profile_tab: tab },
        });
    }

    openSidebarModule(module) {
        if (module === 'letter_ai') {
            return;
        }
        if (module === 'directory') {
            this.action.doAction('kredily.action_kredily_directory');
            return;
        }
        if (module === 'holiday') {
            this.action.doAction('kredily.action_kredily_holiday');
            return;
        }
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: module },
        });
    }

    openAppLauncher() {
        this.action.doAction('kredily.action_kredily_dashboard', {
            additionalContext: { open_module: 'launcher' },
        });
    }

    async setTab(tab) {
        this.state.tab = tab;
        this.state.generateStep = 'form';
        this.state.generateSuccessMsg = '';
        if (tab === 'requests') {
            await this.loadRequests();
        } else if (tab === 'settings') {
            await this.loadSettingsTemplates();
        }
    }

    async onLetterTypeChange(ev) {
        const letterType = ev.target.value;
        this.state.generateForm.letter_type = letterType;
        this.state.generateForm.template_id = '';
        this.state.templatesForType = [];
        if (!letterType) return;
        try {
            const res = await this.rpc('/kredily/letter/templates/list', { letter_type: letterType });
            this.state.templatesForType = res || [];
        } catch (e) {
            console.error('Error loading letter templates:', e);
        }
    }

    onTemplateChange(ev) {
        this.state.generateForm.template_id = ev.target.value;
    }

    openEmployeeDropdown() {
        this.state.employeeDropdownOpen = true;
        if (!this.state.employeeOptions.length && !this.state.employeeSearchLoading) {
            this.searchEmployeeOptions(this.state.employeeSearch);
        }
    }

    closeEmployeeDropdownDelayed() {
        setTimeout(() => { this.state.employeeDropdownOpen = false; }, 150);
    }

    async searchEmployeeOptions(query) {
        this.state.employeeSearchLoading = true;
        try {
            const res = await this.rpc('/kredily/directory/employees/search', { query: query || '' });
            const selectedIds = this.state.selectedEmployees.map((e) => e.id);
            this.state.employeeOptions = (res || []).filter((e) => !selectedIds.includes(e.id));
        } catch (e) {
            console.error('Error searching employees:', e);
            this.state.employeeOptions = [];
        } finally {
            this.state.employeeSearchLoading = false;
        }
    }

    onEmployeeSearchInput(ev) {
        const query = ev.target.value;
        this.state.employeeSearch = query;
        this.state.employeeDropdownOpen = true;
        clearTimeout(this._employeeSearchTimer);
        this._employeeSearchTimer = setTimeout(() => {
            this.searchEmployeeOptions(query);
        }, 250);
    }

    selectEmployeeOption(opt) {
        if (!this.state.selectedEmployees.some((e) => e.id === opt.id)) {
            this.state.selectedEmployees.push(opt);
        }
        this.state.employeeSearch = '';
        this.state.employeeOptions = [];
        this.state.employeeDropdownOpen = false;
    }

    removeSelectedEmployee(id) {
        this.state.selectedEmployees = this.state.selectedEmployees.filter((e) => e.id !== id);
        this.state.employeeOptions = [];
    }

    // ── Step 1 → Step 2: open the Manual Letter editor ──────────
    onCreateClick() {
        const form = this.state.generateForm;
        if (!form.letter_type) {
            alert('Please select a letter type.');
            return;
        }
        if (!form.template_id) {
            alert('Please select a template.');
            return;
        }
        if (!this.state.selectedEmployees.length) {
            alert('Please select at least one employee.');
            return;
        }
        const tpl = this.state.templatesForType.find((t) => String(t.id) === String(form.template_id));
        if (!tpl) {
            alert('Template not found.');
            return;
        }
        this.state.editorTemplateId = tpl.id;
        this.state.editorTemplateName = tpl.name;
        this.state.editorHtml = this._templateBodyToHtml(tpl.body);
        this.state.generateStep = 'manual';
        setTimeout(() => {
            if (this.editorRef.el) {
                this.editorRef.el.innerHTML = this.state.editorHtml;
            }
        }, 0);
    }

    backToForm() {
        this.state.generateStep = 'form';
    }

    _templateBodyToHtml(body) {
        const raw = body || '';
        const wrapFields = (s) => s.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (m, name) => `<strong>{{${name}}}</strong>`);
        // A template saved via "Update Existing Template" already contains real HTML
        // (the editor's innerHTML) - re-escaping it here would corrupt it into visible
        // "&lt;p&gt;" text. Only plain-text templates (e.g. edited via the Settings
        // textarea) need escaping + paragraph-wrapping.
        if (/<[a-z][\s\S]*>/i.test(raw)) {
            return wrapFields(raw);
        }
        const escapeHtml = (s) => s
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const withFields = wrapFields(escapeHtml(raw));
        return withFields.split(/\n\s*\n/).map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`).join('');
    }

    // ── Rich text editor ─────────────────────────────────────────
    onEditorInput(ev) {
        this.state.editorHtml = ev.target.innerHTML;
    }

    saveSelection() {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && this.editorRef.el && this.editorRef.el.contains(sel.anchorNode)) {
            this._savedRange = sel.getRangeAt(0).cloneRange();
        }
    }

    restoreSelection() {
        if (this._savedRange) {
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(this._savedRange);
        }
    }

    _syncEditorHtml() {
        if (this.editorRef.el) {
            this.state.editorHtml = this.editorRef.el.innerHTML;
        }
    }

    applyCommand(cmd, value = null) {
        if (this.editorRef.el) this.editorRef.el.focus();
        document.execCommand(cmd, false, value);
        this._syncEditorHtml();
    }

    applyCommandRestoring(cmd, value = null) {
        this.restoreSelection();
        if (this.editorRef.el) this.editorRef.el.focus();
        document.execCommand(cmd, false, value);
        this._syncEditorHtml();
    }

    onFormatBlockChange(ev) {
        this.applyCommandRestoring('formatBlock', ev.target.value);
    }

    onFontNameChange(ev) {
        if (ev.target.value) this.applyCommandRestoring('fontName', ev.target.value);
    }

    onFontSizeChange(ev) {
        const px = ev.target.value;
        this.restoreSelection();
        if (this.editorRef.el) this.editorRef.el.focus();
        if (px) {
            // execCommand('fontSize') only understands the legacy levels 1-7,
            // not arbitrary pixel sizes. The standard workaround: mark the
            // selection with a throwaway level (7, guaranteed unused by the
            // dropdown itself), then rewrite those <font> tags into an
            // inline px style.
            document.execCommand('fontSize', false, '7');
            if (this.editorRef.el) {
                this.editorRef.el.querySelectorAll('font[size="7"]').forEach((el) => {
                    el.removeAttribute('size');
                    el.style.fontSize = px + 'px';
                });
            }
        } else {
            this._clearInlineStyleOnSelection('font-size');
        }
        this._syncEditorHtml();
    }

    onLineHeightChange(ev) {
        const value = ev.target.value;
        this.restoreSelection();
        if (this.editorRef.el) this.editorRef.el.focus();
        this._applyLineHeight(value);
        this._syncEditorHtml();
    }

    // Clears one inline CSS property from every element touched by the
    // current selection, without disturbing other formatting on them.
    _clearInlineStyleOnSelection(cssProp) {
        const editor = this.editorRef.el;
        const sel = window.getSelection();
        if (!editor || !sel.rangeCount) return;
        const range = sel.getRangeAt(0);
        editor.querySelectorAll('[style]').forEach((el) => {
            if (range.intersectsNode(el)) {
                el.style.removeProperty(cssProp);
                if (!el.getAttribute('style')) el.removeAttribute('style');
            }
        });
    }

    // Line-height has no execCommand equivalent, and only makes sense on
    // block-level elements, so this applies it to every block the current
    // selection touches (falling back to the nearest block ancestor of the
    // caret, or the editor body itself for un-wrapped plain text).
    _applyLineHeight(value) {
        const editor = this.editorRef.el;
        const sel = window.getSelection();
        if (!editor || !sel.rangeCount) return;
        const range = sel.getRangeAt(0);
        const BLOCK_TAGS = ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE'];
        const blocks = new Set();
        editor.querySelectorAll(BLOCK_TAGS.join(',')).forEach((el) => {
            if (range.intersectsNode(el)) blocks.add(el);
        });
        if (blocks.size === 0) {
            let el = range.startContainer;
            el = el.nodeType === 1 ? el : el.parentElement;
            while (el && el !== editor && BLOCK_TAGS.indexOf(el.tagName) === -1) {
                el = el.parentElement;
            }
            blocks.add(el && el !== editor ? el : editor);
        }
        blocks.forEach((el) => {
            if (value) el.style.lineHeight = value;
            else el.style.removeProperty('line-height');
        });
    }

    onTextColorChange(ev) {
        this.applyCommandRestoring('foreColor', ev.target.value);
    }

    onHighlightColorChange(ev) {
        this.applyCommandRestoring('hiliteColor', ev.target.value);
    }

    applyLink() {
        this.restoreSelection();
        const url = window.prompt('Enter URL:', 'https://');
        if (!url) return;
        if (this.editorRef.el) this.editorRef.el.focus();
        document.execCommand('createLink', false, url);
        this._syncEditorHtml();
    }

    toggleMergeFieldMenu() {
        this.saveSelection();
        this.state.mergeFieldMenuOpen = !this.state.mergeFieldMenuOpen;
    }

    insertMergeField(token) {
        this.restoreSelection();
        if (this.editorRef.el) this.editorRef.el.focus();
        document.execCommand('insertHTML', false, `<strong>${token}</strong>&nbsp;`);
        this._syncEditorHtml();
        this.state.mergeFieldMenuOpen = false;
    }

    toggleSaveTemplateMenu() {
        this.state.saveTemplateMenuOpen = !this.state.saveTemplateMenuOpen;
    }

    async updateExistingTemplate() {
        this.state.saveTemplateMenuOpen = false;
        if (!this.state.editorTemplateId) {
            alert('This letter was not started from a saved template.');
            return;
        }
        try {
            await this.rpc('/kredily/letter/templates/update', {
                record_id: this.state.editorTemplateId,
                vals: { body: this.state.editorHtml },
            });
            alert('Template updated.');
        } catch (e) {
            console.error('Error updating template:', e);
            alert('Failed to update template.');
        }
    }

    async saveAsNewTemplate() {
        this.state.saveTemplateMenuOpen = false;
        const name = window.prompt('New template name:', this.state.editorTemplateName + ' (Copy)');
        if (!name) return;
        try {
            await this.rpc('/kredily/letter/templates/create', {
                vals: { name, letter_type: this.state.generateForm.letter_type, body: this.state.editorHtml },
            });
            alert('Saved as a new template.');
        } catch (e) {
            console.error('Error saving template:', e);
            alert('Failed to save template.');
        }
    }

    _revokePreviewUrl() {
        if (this.state.previewPdfUrl) {
            URL.revokeObjectURL(this.state.previewPdfUrl);
            this.state.previewPdfUrl = '';
        }
    }

    async togglePreview() {
        if (this.state.previewOpen) {
            this.state.previewOpen = false;
            this._revokePreviewUrl();
            return;
        }
        this._syncEditorHtml();
        if (!this.state.editorHtml || !this.state.editorHtml.replace(/<[^>]*>/g, '').trim()) {
            alert('The letter body is empty.');
            return;
        }
        this.state.previewOpen = true;
        this.state.previewLoading = true;
        try {
            const employeeId = this.state.selectedEmployees.length ? this.state.selectedEmployees[0].id : null;
            const res = await this.rpc('/kredily/letter/preview_pdf', {
                body_html: this.state.editorHtml,
                employee_id: employeeId,
            });
            if (res.error) {
                alert(res.error);
                this.state.previewOpen = false;
                return;
            }
            const bytes = Uint8Array.from(atob(res.pdf_data), (c) => c.charCodeAt(0));
            this._revokePreviewUrl();
            this.state.previewPdfUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        } catch (e) {
            console.error('Error generating preview:', e);
            alert('Failed to generate preview.');
            this.state.previewOpen = false;
        } finally {
            this.state.previewLoading = false;
        }
    }

    async copyLetterText() {
        const text = (this.editorRef.el ? this.editorRef.el.innerText : '') || '';
        try {
            await navigator.clipboard.writeText(text);
            alert('Letter text copied to clipboard.');
        } catch (e) {
            console.error('Error copying to clipboard:', e);
        }
    }

    async onGenerateLetterClick() {
        this._syncEditorHtml();
        if (!this.state.editorHtml || !this.state.editorHtml.replace(/<[^>]*>/g, '').trim()) {
            alert('The letter body is empty.');
            return;
        }
        this.state.generating = true;
        try {
            await this.rpc('/kredily/letter/generate', {
                vals: {
                    letter_type: this.state.generateForm.letter_type,
                    template_id: this.state.editorTemplateId ? parseInt(this.state.editorTemplateId, 10) : false,
                    employee_ids: this.state.selectedEmployees.map((e) => e.id),
                    body_html: this.state.editorHtml,
                },
            });
            const count = this.state.selectedEmployees.length;
            this.state.selectedEmployees = [];
            this.state.generateForm = { letter_type: '', template_id: '' };
            this.state.templatesForType = [];
            this.state.generateStep = 'form';
            await this.setTab('requests');
            this.state.generateSuccessMsg = `${count} letter(s) generated successfully.`;
        } catch (e) {
            console.error('Error generating letters:', e);
            alert('Failed to generate letters.');
        } finally {
            this.state.generating = false;
        }
    }

    async loadRequests() {
        this.state.requestsLoading = true;
        try {
            const res = await this.rpc('/kredily/letter/requests/list', {});
            this.state.requests = res || [];
        } catch (e) {
            console.error('Error loading letter requests:', e);
        } finally {
            this.state.requestsLoading = false;
        }
    }

    downloadRequest(id) {
        window.open(`/kredily/letter/pdf?record_id=${id}`, '_blank');
    }

    viewRequest(id) {
        window.open(`/kredily/letter/pdf?record_id=${id}&inline=1`, '_blank');
    }

    async releaseRequest(id) {
        try {
            const res = await this.rpc('/kredily/letter/requests/release', { record_id: id });
            if (!res) return;
            const rec = this.state.requests.find((r) => r.id === id);
            if (rec) {
                rec.released = res.released;
                rec.release_date_display = res.release_date_display;
            }
        } catch (e) {
            console.error('Error releasing letter:', e);
            alert('Failed to release letter.');
        }
    }

    askDeleteRequest(id) {
        this.state.deleteRequestConfirmId = id;
    }

    cancelDeleteRequest() {
        this.state.deleteRequestConfirmId = null;
    }

    async confirmDeleteRequest() {
        const id = this.state.deleteRequestConfirmId;
        if (!id) return;
        try {
            await this.rpc('/kredily/letter/requests/delete', { record_id: id });
            this.state.requests = this.state.requests.filter((r) => r.id !== id);
        } catch (e) {
            console.error('Error deleting letter request:', e);
        } finally {
            this.state.deleteRequestConfirmId = null;
        }
    }

    async loadSettingsTemplates() {
        this.state.settingsLoading = true;
        try {
            const res = await this.rpc('/kredily/letter/templates/list', {});
            this.state.settingsTemplates = res || [];
        } catch (e) {
            console.error('Error loading templates:', e);
        } finally {
            this.state.settingsLoading = false;
        }
    }

    openAddTemplateModal() {
        this.state.templateModalMode = 'add';
        this.state.templateForm = { id: null, name: '', letter_type: this.state.letterTypes[0] ? this.state.letterTypes[0].value : '', body: '' };
        this.state.templateModalOpen = true;
    }

    openEditTemplateModal(tpl) {
        this.state.templateModalMode = 'edit';
        this.state.templateForm = { id: tpl.id, name: tpl.name, letter_type: tpl.letter_type, body: tpl.body };
        this.state.templateModalOpen = true;
    }

    closeTemplateModal() {
        this.state.templateModalOpen = false;
    }

    async saveTemplateModal() {
        const form = this.state.templateForm;
        if (!form.name || !form.letter_type || !form.body) {
            alert('Please fill in name, letter type and body.');
            return;
        }
        this.state.templateSaving = true;
        try {
            const vals = { name: form.name, letter_type: form.letter_type, body: form.body };
            if (this.state.templateModalMode === 'add') {
                const rec = await this.rpc('/kredily/letter/templates/create', { vals });
                this.state.settingsTemplates.push(rec);
            } else {
                const rec = await this.rpc('/kredily/letter/templates/update', { record_id: form.id, vals });
                const idx = this.state.settingsTemplates.findIndex((t) => t.id === form.id);
                if (idx !== -1) this.state.settingsTemplates[idx] = rec;
            }
            this.state.templateModalOpen = false;
        } catch (e) {
            console.error('Error saving template:', e);
            alert('Failed to save template.');
        } finally {
            this.state.templateSaving = false;
        }
    }

    askDeleteTemplate(id) {
        this.state.deleteTemplateConfirmId = id;
    }

    cancelDeleteTemplate() {
        this.state.deleteTemplateConfirmId = null;
    }

    async confirmDeleteTemplate() {
        const id = this.state.deleteTemplateConfirmId;
        if (!id) return;
        try {
            await this.rpc('/kredily/letter/templates/delete', { record_id: id });
            this.state.settingsTemplates = this.state.settingsTemplates.filter((t) => t.id !== id);
        } catch (e) {
            console.error('Error deleting template:', e);
        } finally {
            this.state.deleteTemplateConfirmId = null;
        }
    }
}

KredilyLetter.template = "kredily.LetterDashboard";
KredilyLetter.components = { ...(KredilyLetter.components || {}), KredilyTopbarIcons };

registry.category("actions").add("kredily_letter_dashboard", KredilyLetter);
