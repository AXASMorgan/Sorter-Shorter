import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/shell/extensions/prefs.js';

export default class SorterShorterPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        window.set_default_size(600, 400);

        const page = new Adw.PreferencesPage();
        window.add(page);

        const group = new Adw.PreferencesGroup({
            title: this.gettext('General Settings'),
            description: this.gettext('Configure how applications are sorted.'),
        });
        page.add(group);

        // Auto Categorize Row
        const autoRow = new Adw.ActionRow({
            title: this.gettext('Automatic Categorization'),
            subtitle: this.gettext('Sort applications automatically based on their desktop file categories.'),
        });
        group.add(autoRow);

        const autoSwitch = new Gtk.Switch({
            valign: Gtk.Align.CENTER,
        });

        const settings = this.getSettings();
        settings.bind(
            'auto-categorize',
            autoSwitch,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );

        autoRow.add_suffix(autoSwitch);
        autoRow.activatable_widget = autoSwitch;
    }
}
