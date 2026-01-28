import Gio from 'gi://Gio';
import St from 'gi://St';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export default class SorterShorterExtension extends Extension {
    enable() {
        console.log(`Enabling ${this.metadata.name}`);
        this._settings = this.getSettings();

        // Initial run if enabled
        if (this._settings.get_boolean('auto-categorize')) {
            this._organizeApps();
        }

        // Watch for changes
        this._settings.connect('changed::auto-categorize', (settings, key) => {
            if (settings.get_boolean('auto-categorize')) {
                this._organizeApps();
            } else {
                console.log("Auto-categorization configuration changed to disabled.");
            }
        });
    }

    disable() {
        console.log(`Disabling ${this.metadata.name}`);
        this._settings = null;
    }

    _organizeApps() {
        let settings = new Gio.Settings({ schema_id: 'org.gnome.desktop.app-folders' });
        // Get fresh list
        let currentFolderIds = settings.get_strv('folder-children');

        // 1. Load State of Existing Folders
        // We need to manage ALL folders to support moving apps out of them.
        let folderData = {}; // FolderID -> { name: String, apps: Set<AppID>, isModified: Boolean }
        let appToFolderId = new Map(); // AppID -> FolderID
        let folderNameMap = {}; // Name -> FolderID (for finding targets)

        for (let folderId of currentFolderIds) {
            let folderPath = `/org/gnome/desktop/app-folders/folders/${folderId}/`;
            let folderSettings = new Gio.Settings({
                schema_id: 'org.gnome.desktop.app-folders.folder',
                path: folderPath
            });

            let name = folderSettings.get_string('name');
            let apps = folderSettings.get_strv('apps');

            folderData[folderId] = {
                name: name,
                apps: new Set(apps),
                isModified: false
            };

            if (name) folderNameMap[name] = folderId;
            apps.forEach(appId => appToFolderId.set(appId, folderId));
        }

        // 2. Identify Target Categories and English Map
        const _ = this.gettext.bind(this);
        const ENGLISH_TO_KEY = {
            'Games': 'Game',
            'Internet': 'Network',
            'Office': 'Office',
            'Graphics': 'Graphics',
            'Multimedia': 'AudioVideo',
            'System': 'System',
            'Development': 'Development',
            'Utilities': 'Utility',
            'Science': 'Science',
            'Education': 'Education'
        };

        const CATEGORY_MAP = {
            'Game': _('Games'),
            'Network': _('Internet'),
            'Office': _('Office'),
            'Graphics': _('Graphics'),
            'AudioVideo': _('Multimedia'),
            'System': _('System'),
            'Development': _('Development'),
            'Utility': _('Utilities'),
            'Science': _('Science'),
            'Education': _('Education')
        };

        // 2.1 Migration Phase: Handle Legacy English Folders
        // Fixes issue where "System" remains alongside "Sistem" due to uncategorized apps.
        for (let [engName, key] of Object.entries(ENGLISH_TO_KEY)) {
            let localizedName = CATEGORY_MAP[key];
            if (engName === localizedName) continue; // Same language, no action needed

            let oldFolderId = folderNameMap[engName];
            if (oldFolderId) {
                let existingTargetId = folderNameMap[localizedName];

                if (existingTargetId) {
                    // MERGE: Move all apps from Old -> Existing Localized
                    if (oldFolderId !== existingTargetId) {
                        let oldApps = folderData[oldFolderId].apps;
                        let targetApps = folderData[existingTargetId].apps;

                        oldApps.forEach(appId => {
                            targetApps.add(appId);
                            // Update lookup map for subsequent sorting steps
                            appToFolderId.set(appId, existingTargetId);
                        });

                        // Empty old folder so it gets removed
                        oldApps.clear();
                        folderData[oldFolderId].isModified = true;
                        folderData[existingTargetId].isModified = true;
                    }
                } else {
                    // RENAME: Update name of Old -> Localized
                    folderData[oldFolderId].name = localizedName;
                    folderData[oldFolderId].isModified = true;

                    // Update Maps
                    delete folderNameMap[engName];
                    folderNameMap[localizedName] = oldFolderId;
                }
            }
        }

        // 3. Process Apps
        let appInfoList = Gio.AppInfo.get_all();
        let foldersToCreate = new Set();

        appInfoList.forEach(app => {
            if (!app.should_show()) return;
            let id = app.get_id();
            let categories = app.get_categories();
            if (!categories) return;

            let cats = categories.split(';');
            for (let cat of cats) {
                if (CATEGORY_MAP[cat]) {
                    let targetName = CATEGORY_MAP[cat];
                    let targetId;

                    // Resolve Target ID
                    if (folderNameMap[targetName]) {
                        targetId = folderNameMap[targetName];
                    } else {
                        // Create ID
                        targetId = targetName.toLowerCase().replace(/[^a-z0-9]/g, '-');
                        folderNameMap[targetName] = targetId;

                        // Initialize new folder entry if not exists
                        // (It might be in folderData if ID conflict, but standardizing name)
                        if (!folderData[targetId]) {
                            folderData[targetId] = {
                                name: targetName,
                                apps: new Set(),
                                isModified: true
                            };
                            foldersToCreate.add(targetId);
                        }
                    }

                    // Check if Move Needed
                    let currentFolderId = appToFolderId.get(id);

                    if (currentFolderId !== targetId) {
                        // Move operation

                        // 1. Remove from old folder (if any)
                        if (currentFolderId && folderData[currentFolderId]) {
                            folderData[currentFolderId].apps.delete(id);
                            folderData[currentFolderId].isModified = true;
                        }

                        // 2. Add to new folder
                        folderData[targetId].apps.add(id);
                        folderData[targetId].isModified = true;

                        // Update map so we don't process it again or loop
                        appToFolderId.set(id, targetId);
                    }

                    break; // App handled by first matching category
                }
            }
        });

        // 4. Apply Changes
        let finalFolderIds = new Set(currentFolderIds);

        // Add new folders
        foldersToCreate.forEach(id => finalFolderIds.add(id));

        // Remove empty folders?
        // Optional: If a folder becomes empty due to move, we can remove it or leave it.
        // GNOME usually cleans up empty folders, but explicitly removing them from the list is cleaner.
        let foldersToRemove = new Set();
        for (let [id, data] of Object.entries(folderData)) {
            if (data.apps.size === 0 && !foldersToCreate.has(id)) {
                // If it was existing and now empty, remove it
                foldersToRemove.add(id);
                finalFolderIds.delete(id);
            }
        }

        // Write modified folders
        for (let [folderId, data] of Object.entries(folderData)) {
            if (data.isModified && data.apps.size > 0) {
                let folderPath = `/org/gnome/desktop/app-folders/folders/${folderId}/`;
                let folderSettings = new Gio.Settings({
                    schema_id: 'org.gnome.desktop.app-folders.folder',
                    path: folderPath
                });
                folderSettings.set_string('name', data.name);
                folderSettings.set_strv('apps', [...data.apps]);
            }
        }

        // Update main list if changed
        // We compare sets to see if list needs update
        let originalSet = new Set(currentFolderIds);
        let listChanged = false;
        if (finalFolderIds.size !== originalSet.size) listChanged = true;
        else {
            for (let id of finalFolderIds) if (!originalSet.has(id)) listChanged = true;
        }

        if (listChanged) {
            settings.set_strv('folder-children', [...finalFolderIds]);
        }

        console.log("App organization complete (Dynamic Re-sort).");
    }
}
