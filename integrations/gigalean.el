;;; gigalean.el --- Search formal Lean results -*- lexical-binding: t; -*-
;; SPDX-License-Identifier: Apache-2.0
;; Package-Requires: ((emacs "29.1"))
;; Version: 1.2.0
;;; Commentary:
;; M-x gigalean-search previews the submitted query before sending it.
;; M-x gigalean-translate translates Lean 4 code to deterministic EST English.
;; M-x gigalean-spec-audit audits Lean 4 theorem statements for specification alignment.
;;; Code:
(require 'json)
(require 'url-util)
(require 'subr-x)
(require 'seq)

(defgroup gigalean nil "GigaLean search and verification tools." :group 'tools)
(defcustom gigalean-server "https://api.gigalean.org" "API root." :type 'string)
(defcustom gigalean-exclude-private t "Hide private/internal declarations in type search." :type 'boolean)
(defcustom gigalean-prefer-mathlib t "Prioritize Mathlib 4 and Lean 4 core lemmas." :type 'boolean)
(defcustom gigalean-prefer-cslib "auto"
  "Prioritize CSLib declarations: \"auto\", \"true\", or \"false\"."
  :type '(choice (const "auto") (const "true") (const "false")))
(defcustom gigalean-sorry-free t "Exclude declarations containing sorry from type search." :type 'boolean)
(defcustom gigalean-t0-only nil "Restrict type search to T0 cryptographically kernel-verified declarations." :type 'boolean)
(defcustom gigalean-include-compiled t "Include compiled .olean elaborated types." :type 'boolean)
(defcustom gigalean-deduplicate t "Collapse canonical duplicate declarations across forks." :type 'boolean)
(defcustom gigalean-lean-version nil "Optional Lean 4 version filter (e.g. \"4.37.1\" or \"auto\")." :type '(choice (const nil) string))
(defcustom gigalean-api-key nil "Optional GigaLean API key (glk_...) sent via X-GigaLean-Key." :type '(choice (const nil) string))

(defun gigalean--validate-server ()
  (unless (and (string-match-p "\\`\\(?:https://[^/]+\\|http://\\(?:127\\.0\\.0\\.1\\|localhost\\):[0-9]+\\)" gigalean-server)
               (not (string-match-p "[@?#[:space:]]" gigalean-server)))
    (user-error "Use HTTPS or a loopback HTTP server")))

(defun gigalean--auth-args ()
  (let ((key (or gigalean-api-key (getenv "GIGALEAN_KEY"))))
    (if (and (stringp key) (not (string-empty-p (string-trim key))))
        (list "-H" (concat "X-GigaLean-Key: " (string-trim key)))
      nil)))

(defun gigalean--detect-toolchain ()
  (let ((dir (locate-dominating-file default-directory "lean-toolchain")))
    (when dir
      (let* ((raw (string-trim (with-temp-buffer
                                 (insert-file-contents (expand-file-name "lean-toolchain" dir))
                                 (buffer-string))))
             (ver (if (string-match ":v?\\([^[:space:]]+\\)" raw)
                      (match-string 1 raw)
                    (string-remove-prefix "v" raw))))
        (unless (string-empty-p ver) ver)))))

(defun gigalean--detect-cslib ()
  (let ((dir (locate-dominating-file default-directory "lake-manifest.json")))
    (when dir
      (condition-case nil
          (with-temp-buffer
            (insert-file-contents (expand-file-name "lake-manifest.json" dir))
            (string-match-p "\"cslib\"\\|leanprover/cslib" (downcase (buffer-string))))
        (error nil)))))

(defun gigalean--scope-tag (row)
  (let ((is-ml (eq (alist-get 'is_mathlib_core row) t))
        (is-cs (eq (alist-get 'is_cslib_core row) t))
        (is-fc (eq (alist-get 'is_foundation_core row) t))
        (repo (downcase (or (alist-get 'repo row) ""))))
    (cond
     ((or is-ml (string-match-p "/\\(?:mathlib4\\|lean4\\|batteries\\)\\'" repo)) "[Mathlib/Core]")
     ((or is-cs (string-match-p "/cslib\\'" repo) (equal repo "cslib")) "[CSLib]")
     (is-fc "[Core]")
     (t "[External]"))))

(defun gigalean--results (rows)
  (unless (vectorp rows) (user-error "Invalid GigaLean response"))
  (with-current-buffer (get-buffer-create "*GigaLean*")
    (let ((inhibit-read-only t))
      (erase-buffer)
      (special-mode)
      (when (zerop (length rows)) (insert "No matches."))
      (seq-doseq (row rows)
        (let* ((url (alist-get 'url row))
               (is-paper (alist-get 'paper_id row))
               (t0-tag (if (eq (alist-get 't0_verified row) t) " [T0]" ""))
               (prefix (if is-paper "" (concat (gigalean--scope-tag row) t0-tag " ")))
               (dup (alist-get 'duplicate_count row))
               (dup-note (if (and (numberp dup) (> dup 1)) (format " (also in %d repos)" (1- dup)) ""))
               (label (format "%s%s · %s%s"
                              prefix
                              (or (alist-get 'name row) (alist-get 'paper_id row))
                              (alist-get 'repo row)
                              dup-note)))
          (if (and (stringp url)
                   (string-match-p "\\`https://github\\.com/[-_.A-Za-z0-9]+/[-_.A-Za-z0-9]+/\\(?:blob\\|tree\\)/[a-f0-9]\\{40\\}\\(?:/[^[:space:]]*\\)?\\'" url)
                   (not (string-match-p "/\\.\\./" url)))
              (insert-text-button label 'follow-link t 'action (lambda (_) (browse-url url)))
            (insert label))
          (insert "\n" (or (alist-get 'source_header row)
                           (alist-get 'type_sig row)
                           (format "%s files" (alist-get 'file_count row)))
                  "\n\n")))
      (goto-char (point-min)))
    (display-buffer (current-buffer))))

(defun gigalean--show-text (title text)
  (with-current-buffer (get-buffer-create "*GigaLean*")
    (let ((inhibit-read-only t))
      (erase-buffer)
      (special-mode)
      (insert title "\n" (make-string (length title) ?-) "\n\n" text "\n")
      (goto-char (point-min)))
    (display-buffer (current-buffer))))

;;;###autoload
(defun gigalean-search (mode query)
  "Search MODE for the explicitly confirmed QUERY."
  (interactive
   (list (completing-read "Search: " '("theorems" "type" "papers" "missing") nil t)
         (read-string (format "Send query to %s: " gigalean-server)
                      (when (use-region-p) (buffer-substring-no-properties (region-beginning) (region-end))))))
  (gigalean--validate-server)
  (let* ((route (pcase mode ("papers" "papers") ("missing" "leaderboard") (_ "typesearch")))
         (key (pcase mode ("papers" 'papers) ("missing" 'entries) (_ 'hits)))
         (q (if (equal mode "theorems") (concat "\"" query "\"") query))
         (url (concat (string-remove-suffix "/" gigalean-server) "/api/v1/" route))
         (buf (generate-new-buffer " *GigaLean request*"))
         (args (list "curl" "-q" "-fsS" "--get" "--max-time" "30"
                     "--data-urlencode" (concat "q=" q)
                     "--data-urlencode" "include_upstream=false")))
    (when (member mode '("theorems" "type"))
      (let* ((cslib-mode (if (and (equal gigalean-prefer-cslib "auto") (gigalean--detect-cslib))
                             "true"
                           gigalean-prefer-cslib))
             (lv (if (equal gigalean-lean-version "auto")
                     (gigalean--detect-toolchain)
                   gigalean-lean-version)))
        (setq args (append args
                           (list "--data-urlencode" (concat "exclude_private=" (if gigalean-exclude-private "true" "false"))
                                 "--data-urlencode" (concat "prefer_mathlib=" (if gigalean-prefer-mathlib "true" "false"))
                                 "--data-urlencode" (concat "prefer_cslib=" cslib-mode)
                                 "--data-urlencode" (concat "sorry_free=" (if gigalean-sorry-free "true" "false"))
                                 "--data-urlencode" (concat "t0_only=" (if gigalean-t0-only "true" "false"))
                                 "--data-urlencode" (concat "include_compiled=" (if gigalean-include-compiled "true" "false"))
                                 "--data-urlencode" (concat "deduplicate=" (if gigalean-deduplicate "true" "false")))))
        (when (and (stringp lv) (not (string-empty-p lv)))
          (setq args (append args (list "--data-urlencode" (concat "lean_version=" lv)))))))
    (setq args (append args (gigalean--auth-args) (list "--url" url)))
    (make-process :name "gigalean" :buffer buf :noquery t :coding 'utf-8
      :command args
      :sentinel (lambda (proc event)
                  (when (memq (process-status proc) '(exit signal))
                    (unwind-protect
                        (if (zerop (process-exit-status proc))
                            (gigalean--results (alist-get key (json-parse-string (with-current-buffer buf (buffer-string)) :object-type 'alist)))
                          (message "GigaLean request failed %s" event))
                      (kill-buffer buf)))))))

;;;###autoload
(defun gigalean-translate (source)
  "Translate Lean 4 SOURCE into deterministic EST English."
  (interactive
   (list (read-string (format "Lean 4 code to translate (%s): " gigalean-server)
                      (when (use-region-p) (buffer-substring-no-properties (region-beginning) (region-end))))))
  (gigalean--validate-server)
  (let* ((url (concat (string-remove-suffix "/" gigalean-server) "/api/v1/translate"))
         (payload (json-serialize `((source . ,source) (register . "est"))))
         (buf (generate-new-buffer " *GigaLean translate*"))
         (args (append (list "curl" "-q" "-fsS" "--max-time" "30" "-X" "POST"
                             "-H" "Content-Type: application/json" "--data-raw" payload)
                       (gigalean--auth-args)
                       (list "--url" url))))
    (make-process :name "gigalean-translate" :buffer buf :noquery t :coding 'utf-8
      :command args
      :sentinel (lambda (proc event)
                  (when (memq (process-status proc) '(exit signal))
                    (unwind-protect
                        (if (zerop (process-exit-status proc))
                            (let* ((data (json-parse-string (with-current-buffer buf (buffer-string)) :object-type 'alist))
                                   (text (or (alist-get 'english data) (alist-get 'translation data) (format "%S" data))))
                              (gigalean--show-text "GigaLean Lean -> English (EST)" text))
                          (message "GigaLean translate failed %s" event))
                      (kill-buffer buf)))))))

;;;###autoload
(defun gigalean-spec-audit (source &optional informal)
  "Audit Lean 4 SOURCE for statement-specification alignment issues."
  (interactive
   (list (read-string (format "Lean 4 statement to audit (%s): " gigalean-server)
                      (when (use-region-p) (buffer-substring-no-properties (region-beginning) (region-end))))
         (read-string "Optional informal statement (leave blank to skip): ")))
  (gigalean--validate-server)
  (let* ((url (concat (string-remove-suffix "/" gigalean-server) "/api/v1/spec-audit"))
         (obj (if (and (stringp informal) (not (string-empty-p (string-trim informal))))
                  `((source . ,source) (informal_statement . ,(string-trim informal)))
                `((source . ,source))))
         (payload (json-serialize obj))
         (buf (generate-new-buffer " *GigaLean spec-audit*"))
         (args (append (list "curl" "-q" "-fsS" "--max-time" "30" "-X" "POST"
                             "-H" "Content-Type: application/json" "--data-raw" payload)
                       (gigalean--auth-args)
                       (list "--url" url))))
    (make-process :name "gigalean-spec-audit" :buffer buf :noquery t :coding 'utf-8
      :command args
      :sentinel (lambda (proc event)
                  (when (memq (process-status proc) '(exit signal))
                    (unwind-protect
                        (if (zerop (process-exit-status proc))
                            (let* ((data (json-parse-string (with-current-buffer buf (buffer-string)) :object-type 'alist))
                                   (status (or (alist-get 'alignment_status data) "unknown"))
                                   (reading (or (alist-get 'english_reading data) ""))
                                   (findings (alist-get 'findings data))
                                   (lines (if (and (vectorp findings) (> (length findings) 0))
                                              (mapconcat (lambda (f)
                                                           (format "- [%s] %s: %s"
                                                                   (or (alist-get 'severity f) "info")
                                                                   (or (alist-get 'code f) "flag")
                                                                   (or (alist-get 'message f) "")))
                                                         findings "\n")
                                            "- (no alignment flags)")))
                              (gigalean--show-text
                               "GigaLean Statement Alignment Audit"
                               (format "Alignment status: %s\nEnglish reading: %s\n\nFindings:\n%s" status reading lines)))
                          (message "GigaLean spec-audit failed %s" event))
                      (kill-buffer buf)))))))

(provide 'gigalean)
;;; gigalean.el ends here
