#!/bin/bash

# Exit on error
set -e

# Get the directory where the script is located
SOURCE_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Read UUID from metadata.json
if [ -f "$SOURCE_DIR/metadata.json" ]; then
    UUID=$(grep -oP '(?<="uuid": ")[^"]*' "$SOURCE_DIR/metadata.json")
else
    echo "Error: metadata.json not found!"
    exit 1
fi

if [ -z "$UUID" ]; then
    echo "Error: Could not extract UUID from metadata.json"
    exit 1
fi

INSTALL_DIR="$HOME/.local/share/gnome-shell/extensions/$UUID"

echo "Installing extension: $UUID"
echo "Source: $SOURCE_DIR"
echo "Destination: $INSTALL_DIR"

# Create installation directory
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"

# Copy files
echo "Copying files..."
cp "$SOURCE_DIR/extension.js" "$INSTALL_DIR/" 2>/dev/null || true
cp "$SOURCE_DIR/prefs.js" "$INSTALL_DIR/" 2>/dev/null || true
cp "$SOURCE_DIR/metadata.json" "$INSTALL_DIR/"
cp -r "$SOURCE_DIR/schemas" "$INSTALL_DIR/"
if [ -d "$SOURCE_DIR/locale" ]; then
    cp -r "$SOURCE_DIR/locale" "$INSTALL_DIR/"
fi

# Compile schemas
echo "Compiling schemas..."
glib-compile-schemas "$INSTALL_DIR/schemas/"

# Compile translations (if any .po files exist)
if [ -d "$INSTALL_DIR/locale" ]; then
    echo "Compiling translations..."
    for po in $(find "$INSTALL_DIR/locale" -name "*.po"); do
        msgfmt "$po" -o "${po%.po}.mo"
    done
fi

# Enable extension
echo "Enabling extension..."
gnome-extensions enable "$UUID"

echo "Installation complete!"
echo "You may need to restart GNOME Shell for changes to take effect."
echo "  - If using Wayland: Log out and log back in."
echo "  - If using X11: Press Alt+F2, type 'r', and press Enter."
