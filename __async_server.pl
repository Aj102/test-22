use strict;
use warnings;
use HTTP::Daemon;
use HTTP::Response;
use URI::Escape qw(uri_unescape);

my $d = HTTP::Daemon->new(LocalAddr => '127.0.0.1', LocalPort => 8766, ReuseAddr => 1)
    or die "Cannot start: $!";
print "READY\n";

my %mime = (
    html => 'text/html; charset=utf-8', css => 'text/css; charset=utf-8',
    js => 'application/javascript; charset=utf-8', png => 'image/png',
    jpg => 'image/jpeg', jpeg => 'image/jpeg', svg => 'image/svg+xml',
    ico => 'image/x-icon', woff => 'font/woff', woff2 => 'font/woff2',
    mp4 => 'video/mp4', pdf => 'application/pdf'
);

sub slurp {
    my ($p) = @_;
    open(my $f, '<:raw', $p) or return undef;
    local $/;
    my $c = <$f>;
    close $f;
    return $c;
}

sub send_body {
    my ($c, $status, $type, $body) = @_;
    my $r = HTTP::Response->new($status);
    $r->header('Content-Type', $type);
    $r->header('Content-Length', length($body));
    $r->header('Connection', 'close');
    $r->content($body);
    eval { $c->send_response($r) };
}

while (my $c = $d->accept) {
    my $req = $c->get_request;
    if (!$req) { $c->close; next; }
    my $path = $req->uri->path;
    $path =~ s{^/}{};
    $path = uri_unescape($path);
    $path = 'index.html' if $path eq '';
    if ($path =~ /\.\./ || $path =~ m{^[/\\]}) {
        send_body($c, 403, 'text/plain', 'forbidden');
        $c->close;
        next;
    }
    my $body = slurp($path);
    if (!defined $body) {
        send_body($c, 404, 'text/plain', 'not found');
        $c->close;
        next;
    }
    my ($ext) = $path =~ /\.([A-Za-z0-9]+)$/;
    if (lc($ext || '') eq 'html') {
        $body =~ s{<script src="auth\.js"></script>}{<script src="__async_mock.js"></script><script src="auth.js"></script>};
    }
    send_body($c, 200, $mime{lc($ext || '')} || 'application/octet-stream', $body);
    $c->close;
}
