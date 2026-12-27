package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestOvisStartupSelection(t *testing.T) {
	entrypoint, err := os.ReadFile("../docker/entrypoint.sh")
	if err != nil {
		t.Fatal(err)
	}
	text := string(entrypoint)
	start, end := strings.Index(text, "herdr-install-node\n"), strings.LastIndex(text, "\nfor _ in ")
	initEnd := strings.Index(text, "herdr-init-home\n")
	if start < 0 || end < start || initEnd < 0 {
		t.Fatal("startup blocks missing")
	}
	if strings.Contains(text, "herdr plugin action invoke devswha.ovis.start") {
		t.Fatal("entrypoint starts Ovis a second time instead of using the plugin startup hook")
	}
	for _, scenario := range []string{"fresh", "legacy", "ovis", "both", "ovis-token", "token-precedence"} {
		t.Run(scenario, func(t *testing.T) {
			home := t.TempDir()
			bin := filepath.Join(home, "bin")
			if err := os.Mkdir(bin, 0755); err != nil {
				t.Fatal(err)
			}
			for _, name := range []string{"plugin-config", "workspace"} {
				if err := os.Mkdir(filepath.Join(home, name), 0700); err != nil {
					t.Fatal(err)
				}
			}
			write := func(name, content string) {
				t.Helper()
				if err := os.WriteFile(name, []byte(content), 0755); err != nil {
					t.Fatal(err)
				}
			}
			plugins := ""
			if scenario == "legacy" || scenario == "both" {
				plugins += "devswha.herdr-web-ui installed\n"
				if err := os.MkdirAll(filepath.Join(home, ".config/herdr-web-ui"), 0700); err != nil {
					t.Fatal(err)
				}
			}
			if scenario == "ovis" || scenario == "both" {
				plugins += "devswha.ovis installed\n"
			}
			write(filepath.Join(bin, "herdr"), `#!/bin/sh
case "$*" in
  --version) echo 'herdr 0.9.5' ;;
  'plugin list')
    printf '%s' "$PLUGINS"
    if [ -f "$HOME/migrated" ]; then echo 'devswha.ovis installed'; fi
    ;;
  'plugin config-dir devswha.ovis') printf '%s\n' "$HOME/plugin-config" ;;
  server|'status server') ;;
  *) exit 1 ;;
esac
`)
			write(filepath.Join(bin, "bun"), "#!/bin/sh\necho 1.5.0\n")
			write(filepath.Join(bin, "herdr-install-node"), "#!/bin/sh\nexit 0\n")
			write(filepath.Join(home, "ovis-ref"), "v0.5.19\n")
			write(filepath.Join(home, "ovis-install.sh"), `#!/bin/sh
set -eu
[ "$OVIS_REF" = v0.5.19 ]
[ "$OVIS_RUNTIME" = herdr ]
[ "$*" = --no-service ]
grep -qFx "OVIS_TOKEN=$OVIS_TOKEN" "$HOME/plugin-config/env"
echo fresh-installer-ran
`)
			write(filepath.Join(home, "ovis-legacy-ref"), "pinned-legacy-ref\n")
			write(filepath.Join(home, "ovis-legacy-install.sh"), `#!/bin/sh
set -eu
[ "$OVIS_REF" = pinned-legacy-ref ]
touch "$HOME/migrated"
echo legacy-installer-ran
`)
			paths := strings.NewReplacer("/usr/local/share/herdr/", home+"/", "/home/dev/workspace", home+"/workspace")
			script := text[:initEnd] + paths.Replace(text[start:end]) + "\nprintf '%s\\n' \"$OVIS_TOKEN\" \"$OVIS_STATE_DIR\"\n"
			cmd := exec.Command("bash", "-c", script)
			// A clean environment also checks the legacy token alias used by Hub.
			cmd.Env = []string{"PATH=" + bin + ":/usr/bin:/bin", "HOME=" + home, "PLUGINS=" + plugins, "HOST=0.0.0.0", "PORT=7317", "HERDR_WEB_TOKEN=test-token"}
			token := "test-token"
			if scenario == "ovis-token" {
				cmd.Env = cmd.Env[:len(cmd.Env)-1]
			}
			if scenario == "ovis-token" || scenario == "token-precedence" {
				token = "ovis-test-token"
				cmd.Env = append(cmd.Env, "OVIS_TOKEN="+token)
			}
			out, err := cmd.CombinedOutput()
			if err != nil {
				t.Fatalf("startup selection: %v: %s", err, out)
			}
			legacy := scenario == "legacy" || scenario == "both"
			fresh := !legacy && scenario != "ovis"
			if strings.Contains(string(out), "fresh-installer-ran") != fresh ||
				strings.Contains(string(out), "legacy-installer-ran") != legacy {
				t.Fatalf("unexpected installer selection: %s", out)
			}
			state := filepath.Join(home, ".config/ovis")
			if legacy {
				state = filepath.Join(home, ".config/herdr-web-ui")
			}
			if !strings.HasSuffix(string(out), token+"\n"+state+"\n") {
				t.Fatalf("token/state selection: %s", out)
			}
		})
	}
}
