;;; gigalean.el --- Search formal Lean results -*- lexical-binding: t; -*-
;; SPDX-License-Identifier: Apache-2.0
;; Package-Requires: ((emacs "29.1"))
;; Version: 1.0.0
;;; Commentary:
;; M-x gigalean-search previews the submitted query before sending it.
;;; Code:
(require 'json)
(require 'url-util)
(require 'subr-x)
(defgroup gigalean nil "GigaLean search." :group 'tools)
(defcustom gigalean-server "https://api.gigalean.org" "API root." :type 'string)

(defun gigalean--results (rows)
  (unless (vectorp rows) (user-error "Invalid GigaLean response"))
  (with-current-buffer (get-buffer-create "*GigaLean*")
    (let ((inhibit-read-only t))
      (erase-buffer)
      (special-mode)
      (when (zerop (length rows)) (insert "No matches."))
      (seq-doseq (row rows)
        (let ((url (alist-get 'url row))
              (label (format "%s · %s" (or (alist-get 'name row) (alist-get 'paper_id row))
                             (alist-get 'repo row))))
          (if (and (stringp url)
                   (string-match-p "\\`https://github\\.com/[-_.A-Za-z0-9]+/[-_.A-Za-z0-9]+/\\(?:blob\\|tree\\)/[a-f0-9]\\{40\\}\\(?:/[^[:space:]]*\\)?\\'" url)
                   (not (string-match-p "/\\.\\./" url)))
              (insert-text-button label 'follow-link t 'action (lambda (_) (browse-url url)))
            (insert label))
          (insert "\n" (or (alist-get 'type_sig row) (format "%s files" (alist-get 'file_count row))) "\n\n")))
      (goto-char (point-min)))
    (display-buffer (current-buffer))))

;;;###autoload
(defun gigalean-search (mode query)
  "Search MODE for the explicitly confirmed QUERY."
  (interactive
   (list (completing-read "Search: " '("theorems" "type" "papers" "missing") nil t)
         (read-string (format "Send query to %s: " gigalean-server)
                      (when (use-region-p) (buffer-substring-no-properties (region-beginning) (region-end))))))
  (unless (and (string-match-p "\\`\\(?:https://[^/]+\\|http://\\(?:127\\.0\\.0\\.1\\|localhost\\):[0-9]+\\)" gigalean-server)
               (not (string-match-p "[@?#[:space:]]" gigalean-server)))
    (user-error "Use HTTPS or a loopback HTTP server"))
  (let* ((route (pcase mode ("papers" "papers") ("missing" "leaderboard") (_ "typesearch")))
         (key (pcase mode ("papers" 'papers) ("missing" 'entries) (_ 'hits)))
         (q (if (equal mode "theorems") (concat "\"" query "\"") query))
         (url (concat (string-remove-suffix "/" gigalean-server) "/api/v1/" route))
         (buf (generate-new-buffer " *GigaLean request*")))
    (make-process :name "gigalean" :buffer buf :noquery t :coding 'utf-8
      :command (list "curl" "-q" "-fsS" "--get" "--max-time" "30" "--data-urlencode"
                     (concat "q=" q) "--data-urlencode" "include_upstream=false" "--url" url)
      :sentinel (lambda (proc event)
                  (when (memq (process-status proc) '(exit signal))
                    (unwind-protect
                        (if (zerop (process-exit-status proc))
                            (gigalean--results (alist-get key (json-parse-string (with-current-buffer buf (buffer-string)) :object-type 'alist)))
                          (message "GigaLean request failed %s" event))
                      (kill-buffer buf)))))))
(provide 'gigalean)
;;; gigalean.el ends here
