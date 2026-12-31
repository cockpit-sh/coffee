class Ctc < Formula
  desc "Cockpit Terminal Companion (CTC): local-first AI helper for your terminal"
  homepage "https://cockpitdev.surge.sh/ctc"
  url "https://github.com/cockpit-sh/ctc/archive/refs/tags/v1.0.0.tar.gz"
  sha256 "PLACEHOLDER"
  license "MIT"
  depends_on "node"

  def install
    bin.install "ctc/bin/ctc.js" => "ctc"
  end

  test do
    assert_match "ctc", shell_output("#{bin}/ctc --version")
  end
end
